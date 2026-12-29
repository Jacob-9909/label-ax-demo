export const WORKSPACE_STEPS = [
  { path: '/products', label: '상품 준비' },
  { path: '/templates', label: '템플릿 관리' },
  { path: '/labels', label: '라벨 인쇄' },
  { path: '/archive', label: '작업 저장소' },
] as const;

export const isWorkspacePath = (pathname: string) => WORKSPACE_STEPS.some(step => step.path === pathname);
