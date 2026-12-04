import { describe, expect, it } from 'vitest';
import { arrange, type MenuItem } from '@/components/ui/ContextMenu';

const item = (label: string, danger = false): MenuItem => ({ label, danger, run: () => {} });
const labels = (xs: MenuItem[]) =>
  xs.map((x) => (x === 'sep' ? '—' : 'heading' in x ? `#${x.heading}` : x.label));

describe('우클릭 메뉴 정리', () => {
  it('위험한 항목은 구분선 아래 맨 끝으로', () => {
    expect(labels(arrange([item('지우기', true), item('복사'), item('열기')]))).toEqual([
      '복사',
      '열기',
      '—',
      '지우기',
    ]);
  });

  it('앞뒤·겹친 구분선과 빈 제목은 지운다', () => {
    expect(
      labels(
        arrange([
          'sep',
          item('복사'),
          'sep',
          'sep',
          { heading: '표정' },
          'sep',
          item('열기'),
          'sep',
        ]),
      ),
    ).toEqual(['복사', '—', '열기']);
  });
});
