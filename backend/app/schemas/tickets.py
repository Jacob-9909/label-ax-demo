"""Improvement request models."""
from typing import Literal

from pydantic import BaseModel, Field, model_validator

TicketStatus = Literal['open', 'in_progress', 'planned', 'deployed']
TicketPriority = Literal['low', 'normal', 'high', 'urgent']


class TicketCreate(BaseModel):
    kind: Literal['bug', 'improvement']
    priority: TicketPriority = 'normal'
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=4000)
    screenshot: str | None = None


class TicketUpdate(BaseModel):
    status: TicketStatus | None = None
    previous_status: TicketStatus | None = None
    priority: TicketPriority | None = None
    previous_priority: TicketPriority | None = None

    @model_validator(mode='after')
    def check_pairs(self):
        has_status = self.status is not None or self.previous_status is not None
        has_priority = self.priority is not None or self.previous_priority is not None
        if has_status and (self.status is None or self.previous_status is None):
            raise ValueError('상태와 이전 상태를 함께 지정하세요.')
        if has_priority and (self.priority is None or self.previous_priority is None):
            raise ValueError('중요도와 이전 중요도를 함께 지정하세요.')
        if not has_status and not has_priority:
            raise ValueError('변경할 상태 또는 중요도를 지정하세요.')
        return self


class TicketCommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
