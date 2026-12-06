import { RotateCcw, Save, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ConfigForm, FormChange, FormErrors } from '../lib/configForm';

export interface ConfigEditor {
  draft: ConfigForm;
  errors: FormErrors;
  onChange: FormChange;
}

interface ConfigPageProps {
  title: string;
  description: string;
  related: { href: string; label: string };
  dirty: boolean;
  saving: boolean;
  busy: boolean;
  invalid: boolean;
  onSave: () => void;
  onReset: () => void;
}

export function ConfigPage({
  title,
  description,
  related,
  dirty,
  saving,
  busy,
  invalid,
  onSave,
  onReset,
  children,
}: ConfigPageProps & { children: ReactNode }) {
  return (
    <form
      className="panel config-panel"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="panel-heading settings-heading">
        <div>
          <h2>{title}</h2>
          <p>
            {description}{' '}
            <a className="text-link" href={related.href}>
              {related.label} →
            </a>
          </p>
        </div>
        <div className="form-actions">
          {dirty && (
            <span className="draft-label">
              <i className="draft-dot" />
              本页有未保存修改
            </span>
          )}
          {dirty && (
            <button type="button" className="button secondary" disabled={busy} onClick={onReset}>
              <RotateCcw size={14} />
              撤销修改
            </button>
          )}
          <button type="submit" className="button primary" disabled={!dirty || busy}>
            <Save size={14} />
            {saving ? '保存中…' : '保存配置'}
          </button>
        </div>
      </div>
      {invalid && (
        <p className="inline-notice error config-error" role="alert">
          请检查本页参数后再保存。
        </p>
      )}
      <fieldset className="config-fields" disabled={busy}>
        {children}
      </fieldset>
    </form>
  );
}

export function ConfigCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section className="config-card">
      <h3>
        <span className="metric-icon">
          <Icon size={16} />
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

type TextField = Exclude<
  {
    [K in keyof ConfigForm]: ConfigForm[K] extends string ? K : never;
  }[keyof ConfigForm],
  'strategyMode' | 'volumeQuote'
>;

export function ConfigInput({
  form,
  name,
  label,
  unit,
  hint,
  disabled,
  placeholder,
}: {
  form: ConfigEditor;
  name: TextField;
  label: string;
  unit?: string;
  hint?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const error = form.errors[name];
  return (
    <div className="form-field">
      <label htmlFor={name}>{label}</label>
      <div className={'input-wrap' + (error ? ' invalid' : '')}>
        <input
          id={name}
          name={name}
          inputMode="decimal"
          autoComplete="off"
          value={form.draft[name]}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? name + '-note' : undefined}
          onChange={(e) => form.onChange(name, e.target.value)}
        />
        {unit && <span aria-hidden="true">{unit}</span>}
      </div>
      {(error || hint) && (
        <small id={name + '-note'} className={error ? 'field-error' : undefined}>
          {error || hint}
        </small>
      )}
    </div>
  );
}

type ToggleField = {
  [K in keyof ConfigForm]: ConfigForm[K] extends boolean ? K : never;
}[keyof ConfigForm];

export function ConfigToggle({
  form,
  name,
  label,
  hint,
  disabled,
}: {
  form: ConfigEditor;
  name: ToggleField;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className="toggle-row" htmlFor={name}>
      <span>
        <strong id={name + '-label'}>{label}</strong>
        {hint && <small id={name + '-note'}>{hint}</small>}
      </span>
      <input
        className="switch"
        type="checkbox"
        id={name}
        name={name}
        disabled={disabled}
        checked={form.draft[name]}
        aria-labelledby={name + '-label'}
        aria-describedby={hint ? name + '-note' : undefined}
        onChange={(e) => form.onChange(name, e.target.checked)}
      />
    </label>
  );
}

export type ConfigPanelActions = Pick<
  ConfigPageProps,
  'busy' | 'dirty' | 'onReset' | 'onSave' | 'saving'
>;
