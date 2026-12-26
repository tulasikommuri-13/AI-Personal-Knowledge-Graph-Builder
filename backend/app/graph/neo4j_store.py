"""Owner-scoped Neo4j graph store with document provenance."""
from __future__ import annotations

import hashlib
import json
import logging
from typing import Any, Iterable

from neo4j import GraphDatabase

from app.core.config import get_settings
from app.core.metrics import instrument
from app.schemas.models import Chunk, Entity, ExtractionResult, Relation

log = logging.getLogger(__name__)


def _json_object(value: Any) -> dict[str, Any]:
    """Return a detached JSON-safe object (Neo4j properties cannot be maps)."""
    if not isinstance(value, dict):
        return {}
    try:
        return json.loads(json.dumps(value, default=str))
    except (TypeError, ValueError):
        return {}


def _stored_properties(value: Any) -> dict[str, Any]:
    try:
        return _json_object(json.loads(value or "{}"))
    except (TypeError, ValueError, json.JSONDecodeError):
        return {}


def _identity(*parts: str) -> str:
    raw = "\x1f".join(parts).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _entity_values(entity: Entity) -> tuple[str, str, str, dict[str, Any]]:
    name = entity.name.strip()
    entity_type = (entity.type or "other").strip().casefold() or "other"
    normalized = " ".join(name.casefold().split())
    return name, normalized, entity_type, _json_object(entity.properties)


class Neo4jStore:
    """Synchronous GraphStore. Missing configuration is an optional no-op."""

    def __init__(self, uri: str | None = None, username: str | None = None,
                 password: str | None = None):
        self.driver = None
        self._credentials = (uri, username, password)

    @instrument("neo4j", "connect")
    def connect(self) -> bool:
        settings = get_settings()
        uri, username, password = self._credentials
        uri = uri if uri is not None else settings.neo4j_uri
        username = username if username is not None else settings.neo4j_username
        password = password if password is not None else settings.neo4j_password
        if not uri:
            log.info("Neo4j is not configured; graph integration is disabled")
            return False
        try:
            driver = GraphDatabase.driver(uri, auth=(username, password))
            driver.verify_connectivity()
            self._migrate_legacy_graph(driver)
            with driver.session() as session:
                session.run("""
                    CREATE CONSTRAINT entity_owner_identity IF NOT EXISTS
                    FOR (e:Entity) REQUIRE (e.owner_id, e.entity_id) IS UNIQUE
                """)
                session.run("""
                    CREATE CONSTRAINT document_owner_identity IF NOT EXISTS
                    FOR (d:Document) REQUIRE (d.owner_id, d.document_id) IS UNIQUE
                """)
                session.run("""
                    CREATE INDEX entity_owner_type IF NOT EXISTS
                    FOR (e:Entity) ON (e.owner_id, e.type)
                """)
            self.driver = driver
            return True
        except Exception:
            try:
                driver.close()
            except Exception:
                pass
            log.error("Neo4j connection or schema initialization failed")
            raise

    @staticmethod
    def _migrate_legacy_graph(driver) -> None:
        """Backfill stable IDs and provenance from the preliminary store shape."""
        with driver.session() as session:
            legacy_entities = session.run("""
                MATCH (e:Entity)
                WHERE e.entity_id IS NULL AND e.owner_id IS NOT NULL
                  AND e.normalized_name IS NOT NULL AND e.type IS NOT NULL
                RETURN e
            """).data()
            for row in legacy_entities:
                entity = row["e"]
                entity_id = _identity(str(entity["owner_id"]),
                                      str(entity["normalized_name"]), str(entity["type"]))
                session.run("""
                    MATCH (e:Entity {owner_id: $owner_id, normalized_name: $normalized, type: $type})
                    WHERE e.entity_id IS NULL
                    SET e.entity_id = $entity_id,
                        e.properties_json = coalesce(e.properties_json, '{}')
                """, owner_id=entity["owner_id"], normalized=entity["normalized_name"],
                    type=entity["type"], entity_id=entity_id)

            legacy_edges = session.run("""
                MATCH (a:Entity)-[r:RELATED_TO]->(b:Entity)
                WHERE r.edge_id IS NULL AND r.owner_id IS NOT NULL
                  AND a.entity_id IS NOT NULL AND b.entity_id IS NOT NULL
                RETURN a, r, b
            """).data()
            for row in legacy_edges:
                a, relation, b = row["a"], row["r"], row["b"]
                rel_type = " ".join(str(relation.get("relation_type") or relation.get("type") or "related_to").casefold().split()) or "related_to"
                owner = str(relation["owner_id"])
                source, target = str(a["entity_id"]), str(b["entity_id"])
                # Keep every legacy relationship. Its element ID makes the
                # backfilled ID stable on retry without collapsing parallel
                # edges or discarding any relationship-level provenance.
                edge_id = _identity(owner, source, target, rel_type,
                                    str(relation.element_id))
                document_ids = [str(relation["document_id"])] if relation.get("document_id") else []
                session.run("""
                    MATCH ()-[r:RELATED_TO]-()
                    WHERE elementId(r) = $relationship_element_id
                    SET r.edge_id = $edge_id, r.type = $rel_type,
                        r.document_ids = CASE
                            WHEN size(coalesce(r.document_ids, [])) > 0 THEN r.document_ids
                            ELSE $document_ids END,
                        r.properties_json = coalesce(r.properties_json, '{}'),
                        r.manual = coalesce(r.manual, false)
                """, relationship_element_id=relation.element_id, edge_id=edge_id,
                    rel_type=rel_type, document_ids=document_ids)

    def close(self) -> None:
        if self.driver is not None:
            self.driver.close()
            self.driver = None

    def get_driver(self):
        if self.driver is None:
            raise RuntimeError("Neo4j is not connected.")
        return self.driver

    @instrument("neo4j", "upsert_document")
    def upsert_document(self, owner_id: str, document_id: str,
                        chunks: list[Chunk], entities: list[Entity] | ExtractionResult,
                        relations: Iterable[Relation] | None = None) -> None:
        """Upsert entities and optional extracted relations with provenance.

        Entity identity is exact after whitespace/case normalization and includes
        entity type. Existing non-empty properties are retained on conflicts.
        """
        driver = self.get_driver()
        if isinstance(entities, ExtractionResult):
            relations = entities.relations if relations is None else relations
            entity_rows = entities.entities
        else:
            entity_rows = entities
        ids: dict[tuple[str, str], str] = {}
        with driver.session() as session:
            session.run("""
                MERGE (d:Document {owner_id: $owner_id, document_id: $document_id})
            """, owner_id=owner_id, document_id=document_id)
            for entity in entity_rows:
                name, normalized, entity_type, props = _entity_values(entity)
                if not normalized:
                    continue
                existing = session.run("""
                    MATCH (e:Entity {owner_id: $owner_id, normalized_name: $normalized, type: $entity_type})
                    RETURN e.entity_id AS entity_id LIMIT 1
                """, owner_id=owner_id, normalized=normalized, entity_type=entity_type).single()
                entity_id = str(existing["entity_id"]) if existing else _identity(owner_id, normalized, entity_type)
                ids[(normalized, entity_type)] = entity_id
                record = session.run("""
                    MERGE (e:Entity {owner_id: $owner_id, entity_id: $entity_id})
                    ON CREATE SET e.name = $name, e.normalized_name = $normalized,
                                  e.type = $entity_type, e.properties_json = $properties_json,
                                  e.semantic = true
                    ON MATCH SET e.name = CASE WHEN trim(coalesce(e.name, '')) = '' THEN $name ELSE e.name END,
                                 e.properties_json = CASE WHEN coalesce(e.properties_json, '{}') = '{}'
                                                          THEN $properties_json ELSE e.properties_json END,
                                 e.semantic = true
                    WITH e
                    MATCH (d:Document {owner_id: $owner_id, document_id: $document_id})
                    MERGE (e)-[m:MENTIONED_IN]->(d)
                    ON CREATE SET m.chunk_ids = $chunk_ids
                    ON MATCH SET m.chunk_ids = coalesce(m.chunk_ids, []) +
                        [chunk_id IN $chunk_ids WHERE NOT chunk_id IN coalesce(m.chunk_ids, [])]
                    RETURN e.properties_json AS properties_json
                """, owner_id=owner_id, document_id=document_id, entity_id=entity_id,
                    name=name, normalized=normalized, entity_type=entity_type,
                    chunk_ids=[str(value) for value in entity.chunk_ids],
                    properties_json=json.dumps(props, ensure_ascii=False, sort_keys=True))
                # Fill only missing keys, preserving the already stored values.
                row = record.single()
                current = _stored_properties(row["properties_json"]) if row else {}
                merged = {**props, **current}
                if merged != current:
                    session.run("""
                        MATCH (e:Entity {owner_id: $owner_id, entity_id: $entity_id})
                        SET e.properties_json = $properties_json
                    """, owner_id=owner_id, entity_id=entity_id,
                        properties_json=json.dumps(merged, ensure_ascii=False, sort_keys=True))

            for relation in relations or ():
                source_name = " ".join(relation.source.strip().casefold().split())
                target_name = " ".join(relation.target.strip().casefold().split())
                source_ids = [value for (name, _), value in ids.items() if name == source_name]
                target_ids = [value for (name, _), value in ids.items() if name == target_name]
                if not source_ids or not target_ids:
                    continue
                rel_type = " ".join((relation.type or "related_to").strip().casefold().split()) or "related_to"
                for source_id in source_ids:
                    for target_id in target_ids:
                        edge_id = _identity(owner_id, source_id, target_id, rel_type)
                        relation_properties = _json_object(relation.properties)
                        stored = session.run("""
                            MATCH (a:Entity {owner_id: $owner_id, entity_id: $source_id})
                            MATCH (b:Entity {owner_id: $owner_id, entity_id: $target_id})
                            MERGE (a)-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]->(b)
                            ON CREATE SET r.type = $rel_type, r.properties_json = $properties_json,
                                          r.document_ids = [$document_id], r.manual = false
                            ON MATCH SET r.document_ids = CASE
                                WHEN $document_id IN coalesce(r.document_ids, []) THEN r.document_ids
                                ELSE coalesce(r.document_ids, []) + $document_id END,
                                r.type = coalesce(r.type, $rel_type),
                                r.properties_json = CASE WHEN coalesce(r.properties_json, '{}') = '{}'
                                                         THEN $properties_json ELSE r.properties_json END
                            RETURN r.properties_json AS properties_json
                        """, owner_id=owner_id, source_id=source_id, target_id=target_id,
                            edge_id=edge_id, rel_type=rel_type,
                            properties_json=json.dumps(relation_properties, ensure_ascii=False, sort_keys=True),
                            document_id=document_id).single()
                        current = _stored_properties(stored["properties_json"]) if stored else {}
                        merged = {**relation_properties, **current}
                        evidence = []
                        seen_evidence = set()
                        for item in [*relation_properties.get("evidence", []), *current.get("evidence", [])]:
                            if not isinstance(item, dict):
                                continue
                            evidence_key = (item.get("chunk_id"), item.get("page"), item.get("slide"), item.get("passage"))
                            if evidence_key not in seen_evidence:
                                seen_evidence.add(evidence_key)
                                evidence.append(item)
                        if evidence:
                            merged["evidence"] = evidence
                        if merged != current:
                            session.run("""
                                MATCH ()-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]-()
                                SET r.properties_json = $properties_json
                            """, owner_id=owner_id, edge_id=edge_id,
                                properties_json=json.dumps(merged, ensure_ascii=False, sort_keys=True))

    # Compatibility for callers of the preliminary implementation.
    def upsert(self, owner_id: str, document_id: str, result: ExtractionResult) -> None:
        self.upsert_document(owner_id, document_id, [], result)

    @instrument("neo4j", "subgraph")
    def subgraph(self, owner_id: str, filters: dict[str, Any] | None = None) -> dict[str, list[dict[str, Any]]]:
        filters = filters or {}
        params: dict[str, Any] = {"owner_id": owner_id}
        where = ["e.owner_id = $owner_id"]
        if filters.get("semantic_only"):
            where.append(
                "(coalesce(e.manual, false) OR "
                "(coalesce(e.semantic, false) AND "
                "coalesce(e.properties_json, '{}') CONTAINS '\"semantic_version\": 2'))"
            )
        if filters.get("document_id"):
            where.append("EXISTS { MATCH (e)-[:MENTIONED_IN]->(:Document {owner_id: $owner_id, document_id: $document_id}) }")
            params["document_id"] = str(filters["document_id"])
        if filters.get("entity_type"):
            where.append("e.type = $entity_type")
            params["entity_type"] = str(filters["entity_type"])
        limit = max(1, min(int(filters.get("limit", 1000)), 10000))
        params["limit"] = limit
        driver = self.get_driver()
        with driver.session() as session:
            rows = session.run(f"""
                MATCH (e:Entity)
                WHERE {' AND '.join(where)}
                WITH e ORDER BY e.entity_id LIMIT $limit
                OPTIONAL MATCH (e)-[r:RELATED_TO {{owner_id: $owner_id}}]->(target:Entity {{owner_id: $owner_id}})
                WHERE r IS NULL OR $document_id IS NULL OR $document_id IN coalesce(r.document_ids, []) OR coalesce(r.manual, false)
                RETURN e, properties(r) AS r, target
            """, **{**params, "document_id": params.get("document_id")}).data()
        nodes: dict[str, dict[str, Any]] = {}
        edges: dict[str, dict[str, Any]] = {}
        for row in rows:
            entity = row["e"]
            props = _stored_properties(entity.get("properties_json"))
            node_id = str(entity.get("entity_id"))
            if node_id not in nodes:
                nodes[node_id] = {"id": node_id, "owner_id": owner_id,
                    "name": entity.get("name", ""), "type": entity.get("type", "other"),
                    "properties": props, "document_ids": [], "chunk_ids": []}
            rel, target = row.get("r"), row.get("target")
            if rel is not None and target is not None:
                target_id = str(target.get("entity_id"))
                target_props = _stored_properties(target.get("properties_json"))
                nodes.setdefault(target_id, {"id": target_id, "owner_id": owner_id,
                    "name": target.get("name", ""), "type": target.get("type", "other"),
                    "properties": target_props, "document_ids": [], "chunk_ids": []})
                edges[str(rel.get("edge_id"))] = {"id": str(rel.get("edge_id")),
                    "source": node_id, "target": target_id,
                    "type": rel.get("type", "related_to"),
                    "properties": _stored_properties(rel.get("properties_json")),
                    "document_ids": list(rel.get("document_ids") or []),
                    "manual": bool(rel.get("manual", False))}
        # Add entity provenance in one owner-scoped query.
        if nodes:
            with driver.session() as session:
                provenance = session.run("""
                    MATCH (e:Entity {owner_id: $owner_id})-[m:MENTIONED_IN]->(d:Document {owner_id: $owner_id})
                    WHERE e.entity_id IN $entity_ids
                    RETURN e.entity_id AS entity_id, collect(DISTINCT d.document_id) AS document_ids,
                           reduce(ids = [], item IN collect(coalesce(m.chunk_ids, [])) |
                               ids + [chunk_id IN item WHERE NOT chunk_id IN ids]) AS chunk_ids
                """, owner_id=owner_id, entity_ids=list(nodes)).data()
            for item in provenance:
                nodes[item["entity_id"]]["document_ids"] = sorted(set(item["document_ids"]))
                nodes[item["entity_id"]]["chunk_ids"] = item.get("chunk_ids", [])
            with driver.session() as session:
                manual_rows = session.run("""
                    MATCH (e:Entity {owner_id: $owner_id})
                    WHERE e.entity_id IN $entity_ids
                    RETURN e.entity_id AS entity_id, coalesce(e.manual, false) AS manual
                """, owner_id=owner_id, entity_ids=list(nodes)).data()
            for item in manual_rows:
                nodes[item["entity_id"]]["manual"] = bool(item.get("manual", False))
        if filters.get("semantic_only"):
            nodes = {
                node_id: node
                for node_id, node in nodes.items()
                if node.get("manual", False)
                or node.get("properties", {}).get("semantic_version") == 2
            }
            edges = {
                edge_id: edge
                for edge_id, edge in edges.items()
                if edge.get("source") in nodes and edge.get("target") in nodes
            }
        return {"nodes": list(nodes.values()), "edges": list(edges.values())}

    @instrument("neo4j", "delete_document")
    def delete_document(self, owner_id: str, document_id: str) -> None:
        driver = self.get_driver()
        with driver.session() as session:
            relationship_rows = session.run("""
                MATCH ()-[r:RELATED_TO {owner_id: $owner_id}]-()
                WHERE $document_id IN coalesce(r.document_ids, [])
                RETURN r.edge_id AS edge_id, r.properties_json AS properties_json
            """, owner_id=owner_id, document_id=document_id).data()
            for relationship in relationship_rows:
                properties = _stored_properties(relationship.get("properties_json"))
                evidence = [item for item in properties.get("evidence", [])
                            if not isinstance(item, dict)
                            or (item.get("document_id") != document_id
                                and not str(item.get("chunk_id", "")).startswith(f"{document_id}:"))]
                if evidence:
                    properties["evidence"] = evidence
                else:
                    properties.pop("evidence", None)
                session.run("""
                    MATCH ()-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]-()
                    SET r.properties_json = $properties_json
                """, owner_id=owner_id, edge_id=relationship["edge_id"],
                    properties_json=json.dumps(properties, ensure_ascii=False, sort_keys=True))
            # Remove only this document's edge provenance. Keep manually created edges.
            session.run("""
                MATCH ()-[r:RELATED_TO {owner_id: $owner_id}]-()
                WHERE $document_id IN coalesce(r.document_ids, [])
                SET r.document_ids = [id IN r.document_ids WHERE id <> $document_id]
                WITH r WHERE size(r.document_ids) = 0 AND NOT coalesce(r.manual, false)
                DELETE r
            """, owner_id=owner_id, document_id=document_id)
            session.run("""
                MATCH (e:Entity {owner_id: $owner_id})-[:MENTIONED_IN]->
                      (d:Document {owner_id: $owner_id, document_id: $document_id})
                OPTIONAL MATCH (e)-[r:MENTIONED_IN]->(other:Document {owner_id: $owner_id})
                WHERE other.document_id <> $document_id
                WITH e, count(r) AS remaining
                MATCH (e)-[m:MENTIONED_IN]->(d)
                DELETE m
                WITH e, remaining WHERE remaining = 0
                OPTIONAL MATCH (e)-[manual:RELATED_TO {owner_id: $owner_id}]-()
                WHERE coalesce(manual.manual, false)
                WITH e, count(manual) AS manual_degree
                WHERE manual_degree = 0
                DETACH DELETE e
            """, owner_id=owner_id, document_id=document_id)
            session.run("""
                MATCH (d:Document {owner_id: $owner_id, document_id: $document_id})
                DETACH DELETE d
            """, owner_id=owner_id, document_id=document_id)

    @instrument("neo4j", "create_node")
    def create_node(self, owner_id: str, name: str, entity_type: str = "other",
                    properties: dict[str, Any] | None = None) -> dict[str, Any]:
        name = name.strip()
        normalized = " ".join(name.casefold().split())
        entity_type = " ".join((entity_type or "other").casefold().split()) or "other"
        if not normalized:
            raise ValueError("Node name cannot be empty.")
        node_id = _identity(owner_id, normalized, entity_type)
        props = _json_object(properties or {})
        with self.get_driver().session() as session:
            row = session.run("""
                MERGE (e:Entity {owner_id: $owner_id, entity_id: $node_id})
                ON CREATE SET e.name = $name, e.normalized_name = $normalized,
                              e.type = $entity_type, e.properties_json = $properties_json,
                              e.manual = true
                ON MATCH SET e.manual = true
                RETURN e
            """, owner_id=owner_id, node_id=node_id, name=name, normalized=normalized,
                entity_type=entity_type,
                properties_json=json.dumps(props, ensure_ascii=False, sort_keys=True)).single()
        return self._node_result(row["e"], owner_id)

    @staticmethod
    def _node_result(node, owner_id: str) -> dict[str, Any]:
        return {"id": str(node.get("entity_id")), "owner_id": owner_id,
                "name": node.get("name", ""), "type": node.get("type", "other"),
                "properties": _stored_properties(node.get("properties_json")),
                "document_ids": [], "chunk_ids": []}

    @instrument("neo4j", "update_node")
    def update_node(self, owner_id: str, node_id: str,
                    properties: dict[str, Any], name: str | None = None,
                    entity_type: str | None = None) -> dict[str, Any] | None:
        patch = _json_object(properties)
        normalized = " ".join(name.casefold().split()) if name is not None else None
        if name is not None and not normalized:
            raise ValueError("Node name cannot be empty.")
        normalized_type = " ".join(entity_type.casefold().split()) if entity_type is not None else None
        if entity_type is not None and not normalized_type:
            raise ValueError("Node type cannot be empty.")
        with self.get_driver().session() as session:
            row = session.run("""
                MATCH (e:Entity {owner_id: $owner_id, entity_id: $node_id})
                RETURN e
            """, owner_id=owner_id, node_id=node_id).single()
            if row is None:
                return None
            if normalized is not None or normalized_type is not None:
                duplicate = session.run("""
                    MATCH (other:Entity {owner_id: $owner_id})
                    WHERE other.entity_id <> $node_id
                      AND other.normalized_name = coalesce($normalized, other.normalized_name)
                      AND other.type = coalesce($entity_type, other.type)
                    RETURN other.entity_id AS entity_id LIMIT 1
                """, owner_id=owner_id, node_id=node_id, normalized=normalized,
                    entity_type=normalized_type).single()
                if duplicate:
                    raise ValueError("A concept with this name and type already exists.")
            current = _stored_properties(row["e"].get("properties_json"))
            current.update(patch)
            node = session.run("""
                MATCH (e:Entity {owner_id: $owner_id, entity_id: $node_id})
                SET e.properties_json = $properties_json,
                    e.name = coalesce($name, e.name),
                    e.normalized_name = coalesce($normalized, e.normalized_name),
                    e.type = coalesce($entity_type, e.type)
                RETURN e
            """, owner_id=owner_id, node_id=node_id,
                properties_json=json.dumps(current, ensure_ascii=False, sort_keys=True),
                name=name, normalized=normalized, entity_type=normalized_type).single()["e"]
        return self._node_result(node, owner_id)

    @instrument("neo4j", "create_relationship")
    def create_relationship(self, owner_id: str, source_id: str, target_id: str,
                            relation_type: str = "related_to",
                            properties: dict[str, Any] | None = None) -> dict[str, Any] | None:
        relation_type = " ".join((relation_type or "related_to").casefold().split()) or "related_to"
        edge_id = _identity(owner_id, source_id, target_id, relation_type)
        with self.get_driver().session() as session:
            row = session.run("""
                MATCH (a:Entity {owner_id: $owner_id, entity_id: $source_id})
                MATCH (b:Entity {owner_id: $owner_id, entity_id: $target_id})
                MERGE (a)-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]->(b)
                ON CREATE SET r.type = $relation_type, r.properties_json = $properties_json,
                              r.document_ids = [], r.manual = true
                ON MATCH SET r.manual = true
                RETURN r
            """, owner_id=owner_id, source_id=source_id, target_id=target_id,
                edge_id=edge_id, relation_type=relation_type,
                properties_json=json.dumps(_json_object(properties or {}), ensure_ascii=False, sort_keys=True)).single()
        return self._edge_result(row["r"], source_id, target_id) if row else None

    @staticmethod
    def _edge_result(edge, source_id: str, target_id: str) -> dict[str, Any]:
        return {"id": str(edge.get("edge_id")), "source": source_id, "target": target_id,
                "type": edge.get("type", "related_to"),
                "properties": _stored_properties(edge.get("properties_json")),
                "document_ids": list(edge.get("document_ids") or []),
                "manual": bool(edge.get("manual", False))}

    @instrument("neo4j", "update_relationship")
    def update_relationship(self, owner_id: str, edge_id: str,
                            relation_type: str | None = None,
                            properties: dict[str, Any] | None = None) -> dict[str, Any] | None:
        with self.get_driver().session() as session:
            row = session.run("""
                MATCH (a:Entity)-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]->(b:Entity)
                WHERE a.owner_id = $owner_id AND b.owner_id = $owner_id
                RETURN r, a.entity_id AS source, b.entity_id AS target
            """, owner_id=owner_id, edge_id=edge_id).single()
            if row is None:
                return None
            current = _stored_properties(row["r"].get("properties_json"))
            current.update(_json_object(properties or {}))
            updated = session.run("""
                MATCH (a:Entity)-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]->(b:Entity)
                WHERE a.owner_id = $owner_id AND b.owner_id = $owner_id
                SET r.type = coalesce($relation_type, r.type), r.properties_json = $properties_json,
                    r.manual = true
                RETURN r
            """, owner_id=owner_id, edge_id=edge_id, relation_type=relation_type,
                properties_json=json.dumps(current, ensure_ascii=False, sort_keys=True)).single()["r"]
        return self._edge_result(updated, str(row["source"]), str(row["target"]))

    @instrument("neo4j", "delete_relationship")
    def delete_relationship(self, owner_id: str, edge_id: str) -> bool:
        with self.get_driver().session() as session:
            result = session.run("""
                MATCH ()-[r:RELATED_TO {owner_id: $owner_id, edge_id: $edge_id}]-()
                DELETE r RETURN count(r) AS deleted
            """, owner_id=owner_id, edge_id=edge_id).single()
        return bool(result and result["deleted"])

    @instrument("neo4j", "delete_node")
    def delete_node(self, owner_id: str, node_id: str) -> bool:
        """Delete only owner-scoped manual nodes with no document provenance."""
        with self.get_driver().session() as session:
            result = session.run("""
                MATCH (e:Entity {owner_id: $owner_id, entity_id: $node_id})
                WHERE NOT (e)-[:MENTIONED_IN]->(:Document)
                DETACH DELETE e RETURN count(e) AS deleted
            """, owner_id=owner_id, node_id=node_id).single()
        return bool(result and result["deleted"])
