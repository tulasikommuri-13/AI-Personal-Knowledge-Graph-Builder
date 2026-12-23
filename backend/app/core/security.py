from datetime import datetime, timedelta, timezone
from typing import Any
import jwt
from pwdlib import PasswordHash
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.core.config import get_settings
from app.core.errors import AppError

_hash = PasswordHash.recommended()
_bearer = HTTPBearer(auto_error=False)
def hash_password(password: str) -> str: return _hash.hash(password)
def verify_password(password: str, hashed: str) -> bool: return _hash.verify(password, hashed)
def create_access_token(user_id: str) -> str:
    s=get_settings(); now=datetime.now(timezone.utc)
    return jwt.encode({'sub':user_id,'iat':now,'exp':now+timedelta(minutes=s.access_token_expire_minutes)},s.jwt_secret,algorithm=s.jwt_algorithm)
def decode_access_token(token: str) -> dict[str, Any]:
    s=get_settings()
    try: return jwt.decode(token,s.jwt_secret,algorithms=[s.jwt_algorithm])
    except jwt.PyJWTError as e: raise AppError(401,'UNAUTHORIZED','Invalid or expired access token.') from e
async def get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict[str, Any]:
    if credentials is None: raise AppError(401,'UNAUTHORIZED','Bearer token required.')
    claims=decode_access_token(credentials.credentials)
    from app.db.mongo import get_database
    user=await get_database().users.find_one({'_id':claims.get('sub')})
    if not user: raise AppError(401,'UNAUTHORIZED','User no longer exists.')
    return user
