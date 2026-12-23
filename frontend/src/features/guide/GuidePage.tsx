import { IconArrowRight, IconChecklist, IconExternalLink, IconFileImport, IconPrinter, IconTemplate, IconTrendingUp, type Icon } from '@tabler/icons-react';
import { Link } from 'react-router';
import { DatabaseInfo } from './DatabaseInfo';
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
    text: '상품 마스터 PDF나 엑셀 또는 CSV 파일을 올립니다. 표 파일은 열 제목을 상품 항목에 연결한 뒤 가져오세요. 새 상품을 가져오면 현재 작업 목록이 교체됩니다.',
    link: { to: '/', label: '상품 준비' },
  },
  {
    id: 'review-guide', icon: IconChecklist, title: '정보 검토',
    text: '필수 정보가 비어 있거나 수량이 맞지 않는 상품을 확인하세요. 상품 행의 정보 수정을 누르면 원본 페이지와 대조하며 수정할 수 있습니다.',
    link: { to: '/', label: '상품 준비' },
  },
  {
    id: 'quantity-guide', icon: IconTrendingUp, title: '수량 및 발주량 예측',
    text: '상품 목록에서 인보이스 수량과 라벨 수량을 고친 뒤 수량 저장을 누르세요. 행에서 발주량 예측을 열고 주차 시작일, SKU, 발주량이 있는 주간 실적 파일을 올리세요. 예측 결과는 인쇄 수량을 바꾸지 않습니다.',
    link: { to: '/', label: '상품 준비' },
  },
  {
    id: 'template-guide', icon: IconTemplate, title: '템플릿 관리',
    text: '기존 라벨 디자인을 PDF 또는 PDF 호환 AI로 가져오거나 새 템플릿을 만드세요. 상품 항목을 배치하고 PDF 미리보기로 글자 넘침을 확인합니다. 저장한 양식은 공유함을 통해 다른 사용자에게 전달할 수 있습니다.',
    link: { to: '/templates', label: '템플릿 관리' },
  },
  {
    id: 'print-guide', icon: IconPrinter, title: '라벨 인쇄',
    text: '인쇄할 상품에 템플릿을 적용합니다. 같은 양식을 쓰는 상품을 묶어 적용할 수도 있습니다. 초안이나 추가 문구를 저장한 뒤 사전 검수와 PDF 미리보기를 실행하세요. 인쇄 전 KC 인증 유효성과 법정 표시사항을 담당자가 확인해야 합니다.',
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
        <p className="guide-lede">상품 준비 목록에서 정보와 수량을 확인한 뒤 라벨을 인쇄하세요.</p>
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
      <DatabaseInfo />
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
