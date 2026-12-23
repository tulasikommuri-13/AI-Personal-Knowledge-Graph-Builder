import os, tempfile, inspect, logging
from app.db.mongo import get_database, get_files
from app.ingestion.parser import parse_and_chunk
from app.ingestion.entities import extract_entities
from app.services import integrations
log=logging.getLogger(__name__)
async def _invoke(fn,*args):
    value=fn(*args)
    return await value if inspect.isawaitable(value) else value
async def run_ingestion(document_id:str,owner_id:str):
    db=get_database(); doc=await db.documents.find_one({'_id':document_id,'owner_id':owner_id})
    if not doc:return
    try:
        await db.documents.update_one({'_id':document_id,'owner_id':owner_id},{'$set':{'status':'parsing'}})
        fd,path=tempfile.mkstemp(suffix=os.path.splitext(doc['filename'])[1]); os.close(fd)
        try:
            data=get_files().open_download_stream(doc['file_id']).read()
            with open(path,'wb') as f:f.write(data)
            chunks=parse_and_chunk(path,doc.get('mime',''))
        finally: os.unlink(path)
        await db.documents.update_one({'_id':document_id,'owner_id':owner_id},{'$set':{'status':'extracting'}})
        entities=extract_entities(chunks)
        await db.chunks.delete_many({'document_id':document_id,'owner_id':owner_id})
        if chunks: await db.chunks.insert_many([{'_id':c.id or f'{document_id}:{c.index}','document_id':document_id,'owner_id':owner_id,**c.model_dump()} for c in chunks])
        await db.documents.update_one({'_id':document_id,'owner_id':owner_id},{'$set':{'status':'embedding','chunk_count':len(chunks)}})
        if integrations.vector_store and hasattr(integrations.vector_store,'upsert'): await _invoke(integrations.vector_store.upsert,owner_id,document_id,chunks)
        elif integrations.nlp_service and hasattr(integrations.nlp_service,'embed'): await _invoke(integrations.nlp_service.embed,chunks)
        await db.documents.update_one({'_id':document_id,'owner_id':owner_id},{'$set':{'status':'graphing'}})
        if integrations.graph_store and hasattr(integrations.graph_store,'upsert_document'): await _invoke(integrations.graph_store.upsert_document,owner_id,document_id,chunks,entities)
        await db.documents.update_one({'_id':document_id,'owner_id':owner_id},{'$set':{'status':'ready','error':None}})
    except Exception as exc:
        log.exception('ingestion failed for document %s',document_id)
        await db.documents.update_one({'_id':document_id,'owner_id':owner_id},{'$set':{'status':'failed','error':str(exc)[:500]}})
