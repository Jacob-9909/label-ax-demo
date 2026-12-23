/** Shapes returned by the FastAPI backend. Field names match the JSON exactly. */

export type FieldKey = 'name' | 'sku' | 'price_krw' | 'spec' | 'origin' | 'age' | 'kc' | 'caution' | 'label_copy' | 'static';
export type CellKey = FieldKey | 'empty';
export type Align = 'left' | 'center' | 'right';

export interface LabelElement {
  key: FieldKey;
  label: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  align: Align;
}

export interface GridCell {
  row: number;
  col: number;
  row_span: number;
  col_span: number;
  key: CellKey;
  label: string;
  text: string;
  align: Align;
  font_size?: number | null;
}

export interface LabelGrid {
  rows: number[];
  cols: number[];
  cells: GridCell[];
}

/** Label size in millimetres, base font size in points, and either a grid or free elements (or neither). */
export interface Layout {
  width: number;
  height: number;
  font_size: number;
  elements?: LabelElement[];
  grid?: LabelGrid;
}

export type KcRequired = '예' | '아니요' | '';

/** One product row. All values are strings because they come from PDF, Excel or CSV text. */
export interface Product {
  sku: string;
  name: string;
  price_krw: string;
  spec: string;
  origin: string;
  caution: string;
  age: string;
  kc: string;
  invoice_qty: string;
  label_qty: string;
  kc_required?: KcRequired | string;
  label_copy?: string;
  image?: string;
  source_index?: number;
  source_page?: number;
  layout?: Layout;
  template_id?: number;
  template_revision?: number;
  [key: string]: unknown;
}

export interface SourceFile {
  index: number;
  name: string;
}

export interface WorkspaceData {
  revision: number;
  rows: Product[];
  settings: Layout | null;
  source_name: string | null;
  sources: SourceFile[];
  updated_at: string;
}

export interface Template {
  id: number;
  user_id: number;
  vendor: string;
  name: string;
  layout: Layout;
  revision: number;
  updated_at: string;
  deleted_at?: string | null;
}

export interface Share {
  id: number;
  user_id: number;
  username: string;
  vendor: string;
  name: string;
  created_at: string;
  expires_at: string;
}

export interface SessionUser {
  id: number;
  username: string;
  is_admin: boolean;
}

export interface SessionInfo {
  user: SessionUser | null;
  setup: boolean;
}
