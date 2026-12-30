import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { activePlayers, playerById, type GameState } from '../engine';
import { euro } from './format';
import { cssColor, PieceDisc } from './pieces';

const variants = {
  primary: 'bg-accent text-ink hover:bg-accent-deep active:bg-accent-deep',
  plain: 'border border-line bg-white text-ink hover:border-muted active:bg-board',
  danger: 'border border-danger bg-white text-danger hover:bg-danger hover:text-white',
};

export function Button({
  variant = 'plain', className = '', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return (
    <button
      type="button"
      className={`min-h-10 rounded-md px-3.5 py-1.5 font-semibold transition-colors pointer-coarse:min-h-11 disabled:cursor-not-allowed disabled:border-line disabled:bg-board disabled:text-muted ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  'min-h-10 w-full rounded-md border border-line bg-white px-3 tabular-nums hover:border-muted pointer-coarse:min-h-11 disabled:bg-board disabled:text-muted';

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      {children(id)}
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
    </div>
  );
}

/** For a shared screen: which player a panel is for. */
export function PlayerSelect({ label, state, value, onChange }: {
  label: string; state: GameState; value: string; onChange: (playerId: string) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
          {activePlayers(state).map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
        </select>
      )}
    </Field>
  );
}

/** A whole-euro amount with its own submit button. */
export function AmountForm({
  label, value, onChange, max, action, problem, hint, onSubmit, quick = [], variant = 'plain',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  action: string;
  problem?: string | null;
  hint?: ReactNode;
  onSubmit: (amount: number) => void;
  /** Amounts to fill in with one press. */
  quick?: number[];
  variant?: 'primary' | 'plain';
}) {
  const amount = Number(value);
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= max;
  const tooMuch = Number.isInteger(amount) && amount > max;
  const useMax = <Button disabled={max < 1} onClick={() => onChange(String(max))}>Max</Button>;
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (valid) onSubmit(amount); }}>
      <Field label={label} hint={problem ?? (tooMuch ? `The most is ${euro(max)}.` : hint)}>
        {(id) => (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                id={id} type="number" inputMode="numeric" min={1} max={Math.max(1, max)} step={1} placeholder="€"
                className={inputClass} value={value} disabled={max < 1} onChange={(event) => onChange(event.target.value)}
              />
              {quick.length === 0 && useMax}
              <Button type="submit" variant={variant} disabled={!valid || !!problem} className="shrink-0">{action}</Button>
            </div>
            {quick.length > 0 && (
              <div className="grid grid-cols-4 gap-2">
                {quick.map((step) => <Button key={step} className="px-1" disabled={max < step} onClick={() => onChange(String(step))}>{euro(step)}</Button>)}
                {useMax}
              </div>
            )}
          </div>
        )}
      </Field>
    </form>
  );
}

export function Dialog({ title, subtitle, onClose, children, wide }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog
      ref={ref} aria-labelledby={titleId} onClose={onClose}
      onClick={(event) => { if (event.target === ref.current) ref.current.close(); }}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl bg-panel text-ink ${wide ? 'max-w-2xl' : 'max-w-md'}`}
    >
      <div className="p-5">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-xl font-bold">{title}</h2>
            {subtitle && <p className="text-muted">{subtitle}</p>}
          </div>
          <Button onClick={() => ref.current?.close()}>Close</Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function playerColor(state: GameState, playerId: string): string {
  return cssColor(playerById(state, playerId).color);
}

export function PlayerDot({ state, playerId, className }: { state: GameState; playerId: string; className?: string }) {
  return <PieceDisc piece={playerById(state, playerId).piece} color={playerColor(state, playerId)} className={className} />;
}

export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{children}</dd>
    </div>
  );
}
