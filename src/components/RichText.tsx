/**
 * RichText — text-блок с оглавлением `[[toc]]` или перекрёстными ссылками.
 *
 * Обычный текст рендерится как раньше, без подписки на весь лист: компонент
 * вызывается только когда в тексте есть `[[...]]`. Оглавление строится из
 * заголовков (`#`, `##`, `###`) и ведёт к блоку кликом.
 */
import { useMemo } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { focusBlock } from '../lib/focusBlock';
import {
  buildOutline,
  isTocText,
  refLabel,
  resolveRef,
  splitRefs,
  type OutlineEntry,
} from '../lib/toc';
import { t } from '../i18n';

function goToBlock(id: string): void {
  focusBlock(id);
  useCanvasStore.getState().select(id);
}

function RefChip({
  target,
  alias,
  entry,
}: {
  target: string;
  alias?: string;
  entry: OutlineEntry | null;
}) {
  const label = refLabel(target, alias, entry);
  if (!entry) {
    return (
      <span
        className="rounded bg-[var(--danger-bg)] px-1 text-[var(--danger)]"
        title={t('toc.broken')}
      >
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="rounded bg-[var(--accent-soft)] px-1 text-[var(--accent-line)] hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        goToBlock(entry.id);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      title={t('toc.goTo', { title: entry.title })}
    >
      {label}
    </button>
  );
}

export default function RichText({ raw }: { raw: string }) {
  const blocks = useCanvasStore((s) => s.blocks);
  const outline = useMemo(() => buildOutline(blocks), [blocks]);

  if (isTocText(raw)) {
    if (!outline.length) {
      return <span className="text-[var(--faint)]">{t('toc.empty')}</span>;
    }
    return (
      <nav
        aria-label={t('toc.title')}
        className="flex max-h-[360px] flex-col gap-0.5 overflow-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {outline.map((e) => (
          <button
            key={e.id}
            type="button"
            className="flex items-baseline gap-2 rounded px-1 py-0.5 text-left hover:bg-[var(--accent-soft)]"
            style={{ paddingLeft: 4 + (e.level - 1) * 16 }}
            onClick={(ev) => {
              ev.stopPropagation();
              goToBlock(e.id);
            }}
            onPointerDown={(ev) => ev.stopPropagation()}
          >
            <span className="tabular-nums text-[11px] text-[var(--faint)]">{e.number}</span>
            <span
              className={`text-[14px] text-[var(--ink)] ${e.level === 1 ? 'font-semibold' : ''}`}
            >
              {e.title}
            </span>
          </button>
        ))}
      </nav>
    );
  }

  const parts = splitRefs(raw);
  return (
    <>
      {parts.map((p, i) =>
        p.type === 'text' ? (
          <span key={i}>{p.text}</span>
        ) : (
          <RefChip
            key={i}
            target={p.target}
            alias={p.alias}
            entry={resolveRef(outline, p.target)}
          />
        ),
      )}
    </>
  );
}
