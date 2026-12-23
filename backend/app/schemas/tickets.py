"""Improvement request models."""
from typing import Literal

from pydantic import BaseModel, Field


class TicketCreate(BaseModel):
    kind: Literal['bug', 'improvement']
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=4000)
    screenshot: str | None = None


class TicketUpdate(BaseModel):
    status: Literal['open', 'in_progress', 'planned', 'deployed']
    previous_status: Literal['open', 'in_progress', 'planned', 'deployed']
