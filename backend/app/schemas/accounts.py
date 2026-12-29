"""Login and account management models."""
from pydantic import BaseModel, Field, SecretStr


class Login(BaseModel):
    username: str = Field(pattern=r'^[a-zA-Z0-9_.-]{3,32}$')
    password: SecretStr = Field(min_length=10, max_length=128)


class NewUser(Login):
    is_admin: bool = False


class Status(BaseModel):
    active: bool


class PasswordChange(BaseModel):
    current_password: SecretStr = Field(min_length=10, max_length=128)
    new_password: SecretStr = Field(min_length=10, max_length=128)
