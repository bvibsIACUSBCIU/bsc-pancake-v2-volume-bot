import { useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { instancesApi } from '../api/client';
import type { TradingInstanceInfo } from '../types';

interface InstanceSwitcherProps {
  instances: TradingInstanceInfo[];
  activeId: string;
  onSwitch: (id: string) => void;
  onCreate: (instance: TradingInstanceInfo) => void;
}

export function InstanceSwitcher({ instances, activeId, onSwitch, onCreate }: InstanceSwitcherProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError('');
    try {
      const instance = await instancesApi.create(name.trim());
      dialog.current?.close();
      onCreate(instance);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建实例失败');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="instance-switcher">
      <select aria-label="交易实例" value={activeId} onChange={(event) => onSwitch(event.target.value)}>
        {instances.map((instance) => <option key={instance.id} value={instance.id}>{instance.name}</option>)}
      </select>
      <button
        type="button"
        aria-label="添加实例"
        title="添加实例"
        onClick={() => {
          setName('');
          setError('');
          dialog.current?.showModal();
        }}
      >
        <Plus size={16} />
      </button>
      <dialog
        ref={dialog}
        className="instance-dialog"
        aria-labelledby="instance-dialog-title"
        onCancel={(event) => { if (creating) event.preventDefault(); }}
      >
        <form onSubmit={create}>
          <h2 id="instance-dialog-title">添加交易实例</h2>
          <label htmlFor="instance-name">实例名称</label>
          <input
            id="instance-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如 C / D"
            maxLength={40}
            required
            disabled={creating}
            autoFocus
          />
          {error && <p role="alert">{error}</p>}
          <div className="instance-dialog-actions">
            <button type="button" className="button secondary" disabled={creating} onClick={() => dialog.current?.close()}>
              取消
            </button>
            <button type="submit" className="button primary" disabled={!name.trim() || creating}>
              {creating ? '创建中…' : '创建实例'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
