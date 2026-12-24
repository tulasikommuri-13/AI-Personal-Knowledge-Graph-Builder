from uuid import uuid4
from fastapi import APIRouter, Depends
from app.core.errors import AppError
from app.core.security import hash_password, verify_password, create_access_token, get_current_user
from app.db.mongo import get_database
from app.schemas.models import RegisterRequest, LoginRequest, AuthResponse, UserPublic
router=APIRouter(prefix='/auth',tags=['auth'])
@router.post('/register',response_model=AuthResponse,status_code=201)
async def register(payload:RegisterRequest):
    db=get_database(); email=payload.email.strip().lower()
    if await db.users.find_one({'email':email}): raise AppError(409,'CONFLICT','An account with this email already exists.')
    uid=str(uuid4()); await db.users.insert_one({'_id':uid,'email':email,'password_hash':hash_password(payload.password)})
    return {'access_token':create_access_token(uid),'user':{'id':uid,'email':email}}
@router.post('/login',response_model=AuthResponse)
async def login(payload:LoginRequest):
    user=await get_database().users.find_one({'email':payload.email.strip().lower()})
    if not user or not verify_password(payload.password,user['password_hash']): raise AppError(401,'UNAUTHORIZED','Invalid email or password.')
    return {'access_token':create_access_token(str(user['_id'])),'user':{'id':str(user['_id']),'email':user['email']}}
@router.get('/me',response_model=UserPublic)
async def me(user=Depends(get_current_user)): return {'id':str(user['_id']),'email':user['email']}
