import { IconCheck } from '@tabler/icons-react';
import { Fragment } from 'react';

export interface StepItem {
  id: string;
  label: string;
  description?: string;
  status: 'done' | 'current' | 'upcoming';
  onClick?: () => void;
}

interface StepperProps {
  steps: StepItem[];
  ariaLabel?: string;
  compact?: boolean;
}

/** Responsive multi-step progress indicator showing completed, current and upcoming steps. */
export function Stepper({ steps, ariaLabel = '진행 단계', compact = false }: StepperProps) {
  return (
    <nav className={compact ? 'stepper stepper-compact' : 'stepper'} aria-label={ariaLabel}>
      <ol className="stepper-list">
        {steps.map((step, index) => {
          const content = (
            <>
              <span className="stepper-circle" aria-hidden="true">
                {step.status === 'done' ? <IconCheck size={15} stroke={2.4} /> : index + 1}
              </span>
              <span className="stepper-copy">
                <span className="stepper-label">{step.label}</span>
                {step.description && <span className="stepper-desc">{step.description}</span>}
              </span>
            </>
          );
          return (
            <Fragment key={step.id}>
              <li className={`stepper-item is-${step.status}`} aria-current={step.status === 'current' ? 'step' : undefined}>
                {step.onClick ? (
                  <button type="button" className="stepper-node" onClick={step.onClick}>
                    {content}
                  </button>
                ) : (
                  <div className="stepper-node">{content}</div>
                )}
              </li>
              {index < steps.length - 1 && (
                <li
                  className={step.status === 'done' ? 'stepper-connector is-done' : 'stepper-connector'}
                  aria-hidden="true"
                />
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
