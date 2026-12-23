// Спільний сніг новорічної теми: замети рахує й малює SeasonNewYear, а забавка SnowBuild згрібає з них сніг і повертає назад.

/** Сніговик розбився: точка удару (координати сторінки) і кулі, з яких він був складений (cy — центр над точкою удару). */
export interface SnowBurst { x: number; y: number; balls: { r: number; cy: number }[] }

export interface SnowField {
  /** Згребти сніг із картки між x0 і x1 (px від лівого краю екрана). Повертає, скільки зібрано, px². */
  take: (el: HTMLElement, x0: number, x1: number) => number;
  burst: (b: SnowBurst) => void;
}

/** Поки замети не намальовані (або анімацію вимкнено) — null. */
export const snowField: { current: SnowField | null } = { current: null };
