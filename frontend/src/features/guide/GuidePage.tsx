import { IconArrowRight, IconExternalLink, IconFileImport, IconPrinter, IconTemplate } from '@tabler/icons-react';
import { Link } from 'react-router';
import './guide.css';

const STEPS = [
  {
    title: '상품 준비', to: '/products', icon: IconFileImport,
    topics: [
      ['상품 가져오기', 'PDF, 엑셀, CSV를 올리세요. 엑셀과 CSV는 열 연결을 확인하세요. 가져오면 현재 상품 목록이 교체됩니다.'],
      ['정보 검토', '누락된 항목은 ‘정보 수정’에서 채우세요. PDF는 원본 페이지와 대조할 수 있습니다.'],
      ['수량 및 발주량 예측', '인보이스와 라벨 수량을 확인하고 ‘수량 저장’을 누르세요. ‘발주량 예측’에서 주간 실적이나 샘플로 다음 주 예상치를 볼 수 있습니다. 인쇄에는 저장한 라벨 수량을 씁니다.'],
    ],
  },
  {
    title: '템플릿 관리', to: '/templates', icon: IconTemplate,
    topics: [
      ['양식 만들기', '‘새 템플릿’으로 시작하거나 ‘디자인 가져오기’에서 PDF 또는 PDF 호환 AI 파일을 여세요.'],
      ['항목 연결과 미리보기', '각 문구가 맞는 상품 항목에 연결됐는지 살펴보세요. PDF 미리보기에서 글자가 잘리지 않는지 확인한 뒤 저장하세요.'],
      ['템플릿 공유', '저장한 템플릿에서 ‘공유’를 누르면 다른 사용자가 24시간 동안 공유함에서 가져갈 수 있습니다.'],
    ],
  },
  {
    title: '라벨 인쇄', to: '/labels', icon: IconPrinter,
    topics: [
      ['템플릿 적용', '인쇄할 상품을 선택하고 양식을 적용하세요. 여러 상품에 같은 양식을 한 번에 적용할 수 있습니다.'],
      ['출력 문구 확인', '‘상세 편집’에서 문구를 바꿨다면 ‘텍스트 저장’을 누르세요. ‘PDF 미리보기’에서 라벨 한 장을 확인하세요.'],
      ['검수와 다운로드', '‘사전 검수’ 결과와 함께 KC 인증 유효성, 법정 표시사항을 직접 확인하세요. 문제가 없으면 ‘PDF 생성 및 다운로드’를 누르세요.'],
    ],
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
      <div className="guide-flow">
        {STEPS.map(({ title, to, icon: StepIcon, topics }, index) => (
          <section key={to} className="guide-section" aria-labelledby={`guide-${index}`}>
            <h2 id={`guide-${index}`} className="guide-section-title">
              <StepIcon size={20} stroke={1.75} aria-hidden="true" />{title}
              {index < STEPS.length - 1 && <IconArrowRight className="guide-next" size={20} stroke={1.75} aria-hidden="true" />}
            </h2>
            {topics.map(([heading, text]) => (
              <div key={heading}>
                <h3>{heading}</h3>
                <p>{text}</p>
              </div>
            ))}
            <Link className="guide-link" to={to}>{title}로 이동<IconArrowRight size={16} stroke={1.75} aria-hidden="true" /></Link>
          </section>
        ))}
      </div>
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
