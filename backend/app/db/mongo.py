from motor.motor_asyncio import AsyncIOMotorClient
from gridfs import GridFSBucket
from app.core.config import get_settings

client=None
database=None
files=None
def connect():
    global client,database,files
    s=get_settings()
    if not s.mongodb_uri: return
    client=AsyncIOMotorClient(s.mongodb_uri,serverSelectionTimeoutMS=5000)
    database=client[s.mongodb_db]; files=GridFSBucket(database)
def close():
    global client,database,files
    if client: client.close()
    client=database=files=None
def get_database():
    if database is None: raise RuntimeError('MongoDB is not configured.')
    return database
def get_files():
    if files is None: raise RuntimeError('GridFS is not configured.')
    return files
