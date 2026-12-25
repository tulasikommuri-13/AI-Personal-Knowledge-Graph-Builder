from pydantic import AliasChoices, BaseModel, Field


class Relationship(BaseModel):
    source: str = Field(min_length=1)
    relationship: str = Field(min_length=1)
    target: str = Field(min_length=1)
    confidence: float = Field(default=0.7, ge=0, le=1)


class RelationshipExtraction(BaseModel):
    relationships: list[Relationship] = Field(default_factory=list)


class ExtractedConcept(BaseModel):
    name: str = Field(min_length=1)
    category: str = Field(
        default="concept",
        min_length=1,
        validation_alias=AliasChoices("category", "type"),
    )
    importance: int = Field(default=3, ge=1, le=5)
    confidence: float = Field(default=0.7, ge=0, le=1)
    aliases: list[str] = Field(default_factory=list)


class ConceptExtraction(BaseModel):
    concepts: list[ExtractedConcept] = Field(default_factory=list)
