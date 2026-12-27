import { useMemo, useState } from 'react';
import { CATALOG_ITEMS, catalogIconUrl } from '../data/catalogItems';
import {
  CATEGORY_IDS,
  CATEGORY_NAME,
  QUALITY_IDS,
  QUALITY_NAME,
  QUALITY_COLOR_HEX,
} from '../engine/constants';
import { DEX_TOTAL, dexCount, dexHas } from '../engine/dex';
import type { CategoryId, QualityId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ModalShell } from './ModalShell';
import { PanelIcon } from './IndustrialBits';

type SeenFilter = 'all' | 'seen' | 'unseen';

const QUALITY_TOTALS = QUALITY_IDS.reduce<Record<QualityId, number>>(
  (acc, q) => {
    acc[q] = CATALOG_ITEMS.filter((it) => it.quality === q).length;
    return acc;
  },
  { C: 0, B: 0, A: 0, S: 0, Z: 0 },
);
const AVG_PRICE = Math.round(CATALOG_ITEMS.reduce((sum, it) => sum + it.price, 0) / CATALOG_ITEMS.length);

/** 藏品图鉴（仿绝区零「拍卖大亨」藏品图鉴）：品质 / 品类 / 收录状态筛选 + 搜索 + 收录进度 */
export function CatalogModal() {
  const dex = useGameStore((s) => s.dex);
  const close = useGameStore((s) => s.closeModal);
  const [quality, setQuality] = useState<QualityId | 'all'>('all');
  const [category, setCategory] = useState<CategoryId | 'all'>('all');
  const [seenFilter, setSeenFilter] = useState<SeenFilter>('all');
  const [keyword, setKeyword] = useState('');

  const seen = dexCount(dex);
  const kw = keyword.trim();

  const filtered = useMemo(() => {
    return CATALOG_ITEMS.filter((it) => {
      if (quality !== 'all' && it.quality !== quality) return false;
      if (category !== 'all' && it.category !== category) return false;
      if (seenFilter !== 'all') {
        const has = dexHas(dex, it.id);
        if (seenFilter === 'seen' ? !has : has) return false;
      }
      if (kw && !it.name.includes(kw)) return false;
      return true;
    });
  }, [dex, quality, category, seenFilter, kw]);

  const qualitySeen = useMemo(() => {
    const acc: Record<QualityId, number> = { C: 0, B: 0, A: 0, S: 0, Z: 0 };
    for (const it of CATALOG_ITEMS) {
      if (dexHas(dex, it.id)) acc[it.quality] += 1;
    }
    return acc;
  }, [dex]);

  return (
    <ModalShell title={`藏品图鉴 · ${seen} / ${DEX_TOTAL}`} icon="grid" onClose={close} wide>
      <div className="cat-top">
        <div className="cat-stats" aria-label="图鉴收录统计">
          <div className="cat-stat">
            <small>已收录 / 总数</small>
            <b>
              {seen}
              <i> / {DEX_TOTAL}</i>
            </b>
          </div>
          <div className="cat-stat">
            <small>收录率</small>
            <b>{DEX_TOTAL > 0 ? ((seen / DEX_TOTAL) * 100).toFixed(1) : '0.0'}%</b>
          </div>
          <div className="cat-stat">
            <small>图鉴平均价值</small>
            <b>{fmtMoney(AVG_PRICE)}</b>
          </div>
          {QUALITY_IDS.map((q) => (
            <div className="cat-stat" key={q} style={{ ['--qcolor' as string]: QUALITY_COLOR_HEX[q] }}>
              <small>{QUALITY_NAME[q]}</small>
              <b>
                {qualitySeen[q]}
                <i> / {QUALITY_TOTALS[q]}</i>
              </b>
            </div>
          ))}
        </div>

        <div className="cat-filter-row">
          <span className="cat-filter-label">品质</span>
          <div className="cat-chips" role="group" aria-label="按品质筛选">
            <button type="button" className={`cat-chip${quality === 'all' ? ' is-on' : ''}`} onClick={() => setQuality('all')}>
              全部
            </button>
            {QUALITY_IDS.map((q) => (
              <button
                type="button"
                key={q}
                className={`cat-chip${quality === q ? ' is-on' : ''}`}
                style={{ ['--qcolor' as string]: QUALITY_COLOR_HEX[q] }}
                onClick={() => setQuality(q)}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
        <div className="cat-filter-row">
          <span className="cat-filter-label">品类</span>
          <div className="cat-chips" role="group" aria-label="按品类筛选">
            <button type="button" className={`cat-chip${category === 'all' ? ' is-on' : ''}`} onClick={() => setCategory('all')}>
              全部
            </button>
            {CATEGORY_IDS.map((c) => (
              <button
                type="button"
                key={c}
                className={`cat-chip${category === c ? ' is-on' : ''}`}
                onClick={() => setCategory(c)}
              >
                {CATEGORY_NAME[c]}
              </button>
            ))}
          </div>
        </div>
        <div className="cat-filter-row">
          <span className="cat-filter-label">收录</span>
          <div className="cat-chips cat-chips-grow" role="group" aria-label="按收录状态筛选">
            <button type="button" className={`cat-chip${seenFilter === 'all' ? ' is-on' : ''}`} onClick={() => setSeenFilter('all')}>
              全部
            </button>
            <button type="button" className={`cat-chip${seenFilter === 'seen' ? ' is-on' : ''}`} onClick={() => setSeenFilter('seen')}>
              已收录
            </button>
            <button type="button" className={`cat-chip${seenFilter === 'unseen' ? ' is-on' : ''}`} onClick={() => setSeenFilter('unseen')}>
              未收录
            </button>
            <input
              type="text"
              className="cat-search"
              placeholder="搜索藏品名称…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              aria-label="搜索藏品名称"
            />
          </div>
        </div>
      </div>

      <div className="cat-result-line">
        当前筛选结果 <b>{filtered.length}</b> 件
        {seen === DEX_TOTAL ? ' · 全部图鉴已收录' : ''}
      </div>

      {filtered.length === 0 ? (
        <p className="empty-note">没有符合筛选条件的藏品，试试切换品质 / 品类或清空搜索词。</p>
      ) : (
        <div className="cat-grid">
          {filtered.map((it) => {
            const has = dexHas(dex, it.id);
            return (
              <article
                key={it.id}
                className={`cat-card${has ? ' is-seen' : ''}`}
                style={{ ['--qcolor' as string]: QUALITY_COLOR_HEX[it.quality] }}
              >
                <div className="cat-thumb">
                  <img src={catalogIconUrl(it.icon)} alt="" loading="lazy" decoding="async" />
                  <span className={`cat-mark${has ? ' is-seen' : ''}`}>{has ? '已收录' : '未收录'}</span>
                  <span className="cat-q">{it.quality}</span>
                </div>
                <div className="cat-info">
                  <b title={it.name}>{it.name}</b>
                  <span>{CATEGORY_NAME[it.category]} · {it.w}×{it.h}</span>
                  <small>{fmtMoney(it.price)}</small>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="cat-hint">
        <PanelIcon name="grid" size={12} /> 盲盒揭晓时自动收录全箱藏品；未收录藏品仍可查阅名称、品类、占格与标准价值。
      </p>
    </ModalShell>
  );
}
