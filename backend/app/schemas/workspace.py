"""Workspace save and print request models."""
from pydantic import BaseModel, Field

from app.schemas.layout import Layout


class Workspace(BaseModel):
    revision: int = Field(ge=0)
    rows: list[dict]
    settings: Layout = Layout(width=90, height=52, font_size=9)
    clear_source: bool = False


class PrintJob(Workspace):
    pass


class SavedPrintRequest(BaseModel):
    revision: int = Field(ge=0)
    # Older clients may still send the saved workspace as a consistency check.
    rows: list[dict] | None = Field(default=None, max_length=200)
    settings: Layout | None = None


class RenderJob(SavedPrintRequest):
    filename: str = Field(default='labels.pdf', max_length=255)
    index: int | None = Field(default=None, ge=0)


class PreflightJob(SavedPrintRequest):
    indices: list[int] = Field(min_length=1, max_length=200)


class PreviewJob(SavedPrintRequest):
    index: int = Field(ge=0)
