import { useMemo } from 'react';
import { getLastScope } from '../engine/dependencies';
import type { Scope } from '../engine/mathEngine';
import { useCanvasStore } from '../store/canvasStore';

/**
 * Снапшот scope документа из последнего пересчёта.
 *
 * Подписываемся на `recalcCounter`, а не на весь `blocks`: перемещение блоков,
 * выделение и набор текста не должны пересэмплировать все графики. Scope
 * хранится вне React (модульный `getLastScope`), счётчик — его ревизия.
 * Возвращаем копию: сэмплинг пишет x/y/t в свой объект и не пачкает общий scope.
 */
export function useDocScope(): Scope {
  const rev = useCanvasStore((s) => s.recalcCounter);
  return useMemo(() => {
    void rev;
    return { ...getLastScope() };
  }, [rev]);
}
