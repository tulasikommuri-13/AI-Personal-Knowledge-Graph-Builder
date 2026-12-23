from app.schemas.models import Chunk, Entity
def extract_entities(chunks:list[Chunk])->list[Entity]:
    try:
        import spacy
        nlp=spacy.load('en_core_web_sm')
    except (ImportError,OSError): return []
    mapped={'PERSON':'person','ORG':'organization','GPE':'place','LOC':'place','EVENT':'event','PRODUCT':'concept','WORK_OF_ART':'concept'}; found={}
    for chunk in chunks:
        for item in nlp(chunk.text).ents:
            key=(item.text.strip().casefold(),mapped.get(item.label_,'other'))
            found.setdefault(key,Entity(name=item.text.strip(),type=key[1],chunk_ids=[])).chunk_ids.append(chunk.id or str(chunk.index))
    return list(found.values())
