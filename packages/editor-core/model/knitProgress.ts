import type { RowLayout } from './Board';

/** 編み進めモードの利用権限。`pro`は全段、`trial`は無料で試せる範囲だけ。購入状態を確認中の間も`trial`として扱う。 */
export type KnitAccess = 'pro' | 'trial';

/** 編み図ごとに覚えている段番号。購入済みの記録と試用の記録を分けて持つ。無いものは省く。 */
export type KnitRows = Partial<Record<KnitAccess, number>>;

/** 購入していなくても編み進められる段数。 */
export const KNIT_TRIAL_ROWS = 10;

/** その権限で進める最後の段。 */
export function knitRowLimit(total: number, access: KnitAccess): number {
  return access === 'pro' ? total : Math.min(KNIT_TRIAL_ROWS, total);
}

const rowOf = (layout: RowLayout, index: number) => layout.length - index;

/**
 * 1つの段を、段の追加・削除・取り消しの後も追いかける。
 *
 * 追っている段が消えたら、残っている中で編む順に一つ手前（下）の段へ移る。手前が無ければ1段目にする。
 * 消えた段は覚えておき、取り消しで戻ったらその段へ戻る。
 */
class RowFollower {
  /** 先頭が元の段。消えるたびに、移った先の段を後ろへ足す。末尾の段は`layout`に必ずある。 */
  private anchors: number[];

  constructor(private layout: RowLayout, row: number) {
    const clamped = Math.min(Math.max(1, row), layout.length);
    this.anchors = [layout[layout.length - clamped]];
  }

  get row(): number {
    return rowOf(this.layout, this.layout.indexOf(this.anchors[this.anchors.length - 1]));
  }

  follow(layout: RowLayout): void {
    if (layout === this.layout) return;
    const remaining = new Set(layout);
    const restored = this.anchors.findIndex((id) => remaining.has(id));
    if (restored >= 0) {
      this.anchors.length = restored + 1;
    } else {
      const from = this.layout.indexOf(this.anchors[this.anchors.length - 1]);
      const previous = this.layout.slice(from + 1).find((id) => remaining.has(id));
      this.anchors.push(previous ?? layout[layout.length - 1]);
    }
    this.layout = layout;
  }
}

/**
 * 1つの編み図の進み具合。購入済みと試用の段番号を別々に持ち、盤面の段の並びに追従させる。
 *
 * 保存済みの段番号は、編み図を開いた時の並びに対するもの。読み込みが済む前に段を追加・削除しても
 * 正しい段を指すよう、読み込むまでの並びを順に残しておく。
 */
export class KnitProgress {
  private followers: Partial<Record<KnitAccess, RowFollower>> = {};
  private layout: RowLayout;
  private unread: RowLayout[] | undefined;

  constructor(layout: RowLayout) {
    this.layout = layout;
    this.unread = [layout];
  }

  get loaded(): boolean { return this.unread === undefined; }

  /** 保存済みの段番号を入れる。開いた時の並びに収めた段番号を返す。 */
  load(stored: KnitRows): KnitRows {
    const [opened, ...later] = this.unread ?? [this.layout];
    this.layout = opened;
    this.followers = {};
    for (const access of ['pro', 'trial'] as const) {
      const row = stored[access];
      // 整数でない値は壊れた記録なので、無いものとして扱う。
      if (Number.isInteger(row)) this.followers[access] = new RowFollower(opened, Math.min(row!, knitRowLimit(opened.length, access)));
    }
    const initial = this.rows();
    this.unread = undefined;
    for (const layout of later) this.follow(layout);
    return initial;
  }

  /** 盤面を書き換えるたびに呼ぶ。購入状態にかかわらず、両方の記録を追従させる。 */
  follow(layout: RowLayout): void {
    if (layout === this.layout) return;
    this.layout = layout;
    this.unread?.push(layout);
    this.followers.pro?.follow(layout);
    this.followers.trial?.follow(layout);
  }

  /** 今編んでいる段。購入後にまだ記録が無ければ、試していた段から始める。 */
  row(access: KnitAccess): number {
    const stored = this.rows();
    return (access === 'pro' ? stored.pro : undefined) ?? stored.trial ?? 1;
  }

  /** 覚えている段番号。試用の記録は、無料で試せる範囲に収める。 */
  rows(): KnitRows {
    const { pro, trial } = this.followers;
    return {
      ...(pro ? { pro: pro.row } : {}),
      ...(trial ? { trial: Math.min(trial.row, knitRowLimit(this.layout.length, 'trial')) } : {}),
    };
  }

  /** 編み始めるときに、まだ無い記録を作る。既にある記録は変えない。 */
  begin(access: KnitAccess): void {
    if (!this.followers[access]) this.moveTo(access, this.row(access));
  }

  moveTo(access: KnitAccess, row: number): void {
    this.followers[access] = new RowFollower(this.layout, row);
  }
}
