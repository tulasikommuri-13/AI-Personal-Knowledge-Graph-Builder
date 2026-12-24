from pydantic import BaseModel, Field


class Relationship(BaseModel):
    source: str = Field(min_length=1)
    relationship: str = Field(min_length=1)
    target: str = Field(min_length=1)


class RelationshipExtraction(BaseModel):
    relationships: list[Relationship] = Field(default_factory=list)