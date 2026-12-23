from pydantic import BaseModel, Field


class Relationship(BaseModel):
    source: str = Field(min_length=1)
    relationship: str = Field(min_length=1)
    target: str = Field(min_length=1)


class ExtractionResult(BaseModel):
    relationships: list[Relationship] = Field(default_factory=list)

if __name__ == "__main__":
    result = ExtractionResult(
        relationships=[
            Relationship(
                source="Python",
                relationship="USED_IN",
                target="Machine Learning"
            ),
            Relationship(
                source="TensorFlow",
                relationship="USED_FOR",
                target="Deep Learning"
            )
        ]
    )

    print("Pydantic validation successful!")
    print(result.model_dump_json(indent=2))