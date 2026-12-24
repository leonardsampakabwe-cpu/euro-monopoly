import { MAX_BUYBACK_RATE, type EndTrigger, type Settings } from '../engine';
import { Field, inputClass } from './parts';

const triggers: Record<EndTrigger['type'], { label: string; hint: string; make: () => EndTrigger }> = {
  turnLimit: { label: 'After a number of rounds', hint: 'The richest player wins.', make: () => ({ type: 'turnLimit', rounds: 30 }) },
  timeLimitMinutes: { label: 'After a set time', hint: 'The round is finished, then the richest player wins.', make: () => ({ type: 'timeLimitMinutes', minutes: 60 }) },
  firstBankruptcy: { label: 'At the first bankruptcy', hint: 'The richest player left wins.', make: () => ({ type: 'firstBankruptcy' }) },
  lastPlayerStanding: { label: 'When one player is left', hint: 'Bank loans have no deadline, so this can take very long.', make: () => ({ type: 'lastPlayerStanding' }) },
};

export function SettingsForm({ settings, onChange, disabled }: {
  settings: Settings; onChange: (settings: Settings) => void; disabled?: boolean;
}) {
  const { endTrigger } = settings;
  const limit = endTrigger.type === 'turnLimit' ? endTrigger.rounds : endTrigger.type === 'timeLimitMinutes' ? endTrigger.minutes : null;
  const setLimit = (value: number) => {
    if (!Number.isInteger(value) || value < 1 || value > 1000) return;
    if (endTrigger.type === 'turnLimit') onChange({ ...settings, endTrigger: { type: 'turnLimit', rounds: value } });
    if (endTrigger.type === 'timeLimitMinutes') onChange({ ...settings, endTrigger: { type: 'timeLimitMinutes', minutes: value } });
  };
  const rates = Array.from({ length: MAX_BUYBACK_RATE * 10 + 1 }, (_, index) => index / 10);

  return (
    <fieldset disabled={disabled} className="space-y-4">
      <legend className="mb-2 text-lg font-bold">Settings</legend>
      <Field label="The game ends" hint={triggers[endTrigger.type].hint}>
        {(id) => (
          <select id={id} className={inputClass} value={endTrigger.type} onChange={(event) => onChange({ ...settings, endTrigger: triggers[event.target.value as EndTrigger['type']].make() })}>
            {Object.entries(triggers).map(([type, { label }]) => <option key={type} value={type}>{label}</option>)}
          </select>
        )}
      </Field>
      {limit !== null && (
        <Field label={endTrigger.type === 'turnLimit' ? 'Rounds' : 'Minutes'}>
          {(id) => (
            <input
              key={`${endTrigger.type}:${disabled ? limit : ''}`} id={id} type="number" inputMode="numeric" min={1} max={1000} className={inputClass}
              defaultValue={limit} onChange={(event) => setLimit(event.target.valueAsNumber)}
            />
          )}
        </Field>
      )}
      <Field label="Selling a property to the Bank pays">
        {(id) => (
          <select id={id} className={inputClass} value={settings.bankBuybackRate} onChange={(event) => onChange({ ...settings, bankBuybackRate: Number(event.target.value) })}>
            {rates.map((rate) => <option key={rate} value={rate}>{Math.round(rate * 100)}% of its price</option>)}
          </select>
        )}
      </Field>
      <label className="flex min-h-10 items-center gap-3">
        <input
          type="checkbox" className="size-5 accent-table" checked={settings.allowBuildOnPurchaseTurn}
          onChange={(event) => onChange({ ...settings, allowBuildOnPurchaseTurn: event.target.checked })}
        />
        Players can build on the turn they buy a property
      </label>
    </fieldset>
  );
}
