import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { QUALITY_COLOR_HEX, QUALITY_COLOR_NAME, QUALITY_IDS } from './constants';

describe('品质颜色规范', () => {
  it('按绝区零拍卖大亨品质顺序使用统一颜色', () => {
    expect(QUALITY_IDS).toEqual(['C', 'B', 'A', 'S', 'Z']);
    expect(QUALITY_COLOR_NAME).toEqual({
      C: '绿色',
      B: '蓝色',
      A: '紫色',
      S: '金色',
      Z: '红色',
    });
    expect(QUALITY_COLOR_HEX).toEqual({
      C: '#83bdac',
      B: '#1eb2fe',
      A: '#fd45ff',
      S: '#ffb500',
      Z: '#ff3333',
    });
  });

  it('样式表中的品质 CSS 变量与引擎颜色常量一致', () => {
    const css = readFileSync(new URL('../styles/catalog.css', import.meta.url), 'utf8');
    for (const quality of QUALITY_IDS) {
      expect(css).toContain(`.q-${quality} { --qcolor: ${QUALITY_COLOR_HEX[quality]}; }`);
    }
  });
  
  it('品质颜色变量同时覆盖已揭晓藏品与品质标签', () => {
    const css = readFileSync(new URL('../styles/catalog.css', import.meta.url), 'utf8');
    expect(css).toContain('.box-cell.is-revealed.q-C');
    expect(css).toContain('.attr-chip.q-C');
    expect(css).toContain('.anchor-chip.q-C');
    expect(css).toContain('.bw-top-row.q-C');
  });
});
