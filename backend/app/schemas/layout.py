"""Label layout and template request models."""
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class LabelElement(BaseModel):
    key: Literal['name', 'sku', 'price_krw', 'spec', 'origin', 'age', 'kc', 'caution', 'label_copy', 'static']
    label: str = Field(default='', max_length=80)
    text: str = Field(default='', max_length=200)
    x: float = Field(ge=0, le=190)
    y: float = Field(ge=0, le=130)
    width: float = Field(gt=0, le=190)
    height: float = Field(gt=0, le=130)
    align: Literal['left', 'center', 'right'] = 'left'


class GridCell(BaseModel):
    row: int = Field(ge=0, le=7)
    col: int = Field(ge=0, le=7)
    row_span: int = Field(default=1, ge=1, le=8)
    col_span: int = Field(default=1, ge=1, le=8)
    key: Literal['empty', 'name', 'sku', 'price_krw', 'spec', 'origin', 'age', 'kc', 'caution', 'label_copy', 'static'] = 'empty'
    label: str = Field(default='', max_length=80)
    text: str = Field(default='', max_length=200)
    align: Literal['left', 'center', 'right'] = 'left'
    font_size: float | None = Field(default=None, ge=1, le=18)


class LabelGrid(BaseModel):
    rows: list[float] = Field(min_length=1, max_length=8)
    cols: list[float] = Field(min_length=1, max_length=8)
    cells: list[GridCell] = Field(min_length=1, max_length=64)

    @model_validator(mode='after')
    def valid_grid(self):
        if any(not 1 <= n <= 190 for n in self.rows + self.cols):
            raise ValueError('행 높이와 열 너비는 1mm 이상이어야 합니다.')
        occupied=set()
        for cell in self.cells:
            if cell.row+cell.row_span>len(self.rows) or cell.col+cell.col_span>len(self.cols):
                raise ValueError('셀 병합 범위가 격자를 벗어났습니다.')
            for row in range(cell.row,cell.row+cell.row_span):
                for col in range(cell.col,cell.col+cell.col_span):
                    if (row,col) in occupied: raise ValueError('병합된 셀이 겹칩니다.')
                    occupied.add((row,col))
        if len(occupied)!=len(self.rows)*len(self.cols):
            raise ValueError('격자에 빈 영역이 있습니다.')
        return self


class Layout(BaseModel):
    width: float = Field(gt=0, le=190)
    height: float = Field(gt=0, le=130)
    font_size: float = Field(ge=1, le=18)
    elements: list[LabelElement] | None = Field(default=None, min_length=1, max_length=20)
    grid: LabelGrid | None = None

    @model_validator(mode='after')
    def elements_fit(self):
        if self.grid is not None and self.elements is not None:
            raise ValueError('격자와 자유 배치는 함께 사용할 수 없습니다.')
        if self.grid is not None and (abs(sum(self.grid.rows)-self.height)>0.01 or abs(sum(self.grid.cols)-self.width)>0.01):
            raise ValueError('행 높이와 열 너비의 합이 라벨 크기와 같아야 합니다.')
        if self.elements:
            for element in self.elements:
                if element.x + element.width > self.width + 0.001 or element.y + element.height > self.height + 0.001:
                    raise ValueError('항목이 라벨 영역을 벗어났습니다.')
            for index, a in enumerate(self.elements):
                for b in self.elements[index+1:]:
                    if a.x < b.x+b.width-0.001 and b.x < a.x+a.width-0.001 and a.y < b.y+b.height-0.001 and b.y < a.y+a.height-0.001:
                        raise ValueError('항목 영역이 서로 겹칩니다.')
        return self


class Template(BaseModel):
    vendor: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)
    layout: Layout


class TemplateUpdate(Template):
    revision: int = Field(ge=0)


class TemplatePreview(BaseModel):
    layout: Layout
    row: dict[str, str] = Field(default_factory=dict)
    view: Literal['label', 'sheet'] = 'label'
    format: Literal['png', 'pdf'] = 'png'
