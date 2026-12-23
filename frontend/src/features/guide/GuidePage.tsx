import { IconArrowRight, IconChecklist, IconExternalLink, IconFileImport, IconPrinter, IconTemplate, IconTrendingUp, type Icon } from '@tabler/icons-react';
import { Link } from 'react-router';
import './guide.css';

interface Topic {
  id: string;
  icon: Icon;
  title: string;
  text: string;
  link: { to: string; label: string };
}

const TOPICS: Topic[] = [
  {
    id: 'import-guide', icon: IconFileImport, title: '상품 가져오기',
    text: '상품 마스터 PDF, 엑셀, CSV 파일을 올리세요. 엑셀이나 CSV는 예시 값을 보고 각 열이 올바른 상품 항목에 연결됐는지 확인한 뒤 가져오세요. 새로 가져온 상품은 현재 작업 목록을 교체합니다.',
    link: { to: '/products', label: '상품 준비' },
  },
  {
    id: 'review-guide', icon: IconChecklist, title: '정보 검토',
    text: '필수 정보가 비어 있거나 수량이 맞지 않는 상품을 확인하세요. 상품 행에서 ‘정보 수정’을 누르세요. PDF에서 가져온 상품은 해당 원본 페이지를 옆에 띄워 대조할 수 있습니다.',
    link: { to: '/products', label: '상품 준비' },
  },
  {
    id: 'quantity-guide', icon: IconTrendingUp, title: '수량 및 발주량 예측',
    text: '상품 목록에서 인보이스 수량과 라벨 수량을 확인하고, 수정했으면 ‘수량 저장’을 누르세요. 상품 행의 ‘발주량 예측’에서는 주간 실적 파일을 올리거나 ‘샘플 데이터 사용’을 선택할 수 있습니다. ‘다음 주 예측’을 누르면 실적 그래프, 예상 발주량, 모델별 검증 오차가 표시됩니다. 인쇄에는 저장한 라벨 수량이 사용됩니다.',
    link: { to: '/products', label: '상품 준비' },
  },
  {
    id: 'template-guide', icon: IconTemplate, title: '템플릿 관리',
    text: '‘새 템플릿’으로 양식을 만들거나 ‘디자인 가져오기’에서 PDF 또는 PDF 호환 AI 파일을 여세요. 가져온 디자인은 각 문구가 올바른 상품 항목에 연결됐는지 확인하세요. PDF 미리보기로 글자 넘침을 확인한 뒤 저장하세요. 저장한 템플릿은 ‘공유’를 누르면 다른 사용자가 공유함에서 24시간 동안 가져갈 수 있습니다.',
    link: { to: '/templates', label: '템플릿 관리' },
  },
  {
    id: 'print-guide', icon: IconPrinter, title: '라벨 인쇄',
    text: '출력할 상품을 선택하고 필요한 템플릿을 적용하세요. 여러 상품에 같은 템플릿을 한 번에 적용할 수 있습니다. ‘상세 편집’에서 문구를 고쳤다면 ‘텍스트 저장’을 누르고 ‘PDF 미리보기’로 라벨 한 장을 확인하세요. ‘사전 검수’ 결과에 문제가 없으면 ‘PDF 생성 및 다운로드’를 누르세요. KC 인증 유효성과 법정 표시사항은 인쇄 전에 담당자가 직접 확인해야 합니다.',
    link: { to: '/labels', label: '라벨 인쇄' },
  },
];

const CREDITS = [
  { href: 'https://tabler.io/icons', label: 'Tabler Icons (MIT)' },
  { href: 'https://flagicons.lipis.dev/', label: '국기 flag-icons' },
];

/** 이용 가이드: how the three workspace steps fit together. */
export function GuidePage() {
  return (
    <article className="guide-page">
      <header className="guide-head">
        <h1 className="page-title">이용 가이드</h1>
      </header>
      {TOPICS.map(({ id, icon: TopicIcon, title, text, link }) => (
        <section key={id} className="guide-section" id={id} aria-labelledby={`${id}-title`}>
          <h2 id={`${id}-title`} className="guide-section-title">
            <TopicIcon size={20} stroke={1.75} aria-hidden="true" />{title}
          </h2>
          <p>{text}</p>
          <Link className="guide-link" to={link.to}>{link.label}로 이동<IconArrowRight size={16} stroke={1.75} aria-hidden="true" /></Link>
        </section>
      ))}
      <footer className="guide-footer">
        <a href="/FONT-LICENSE.txt">글꼴 라이선스</a>
        {CREDITS.map(credit => (
          <a key={credit.href} href={credit.href} target="_blank" rel="noreferrer">
            {credit.label}<IconExternalLink size={14} stroke={1.75} aria-hidden="true" /><span className="sr-only">(새 창)</span>
          </a>
        ))}
      </footer>
    </article>
  );
}
