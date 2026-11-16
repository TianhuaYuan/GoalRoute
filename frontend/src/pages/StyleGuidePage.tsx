import { EmptyState } from '@/components/EmptyState';
import { PageContainer } from '@/components/PageContainer';

interface Sample {
  name: string;
  spec: string;
  className: string;
  note: string;
}

/** 十档样张（6 档字号按用途拆开）：字号 / 行高 / 字重 / 字间距 / 颜色全部落在同一套 token 上。
    这里是全站字号的唯一契约：spec 写的就是浏览器实测值，@theme 的 --text-* 必须与之一致。
    正文 14/22 是目标值，尚未落地（会连锁改行高与列宽，单独立项），因此不在样张里冒充已实现。 */
const SAMPLES: Sample[] = [
  { name: '标题', spec: '28 / 32 · 600', className: 'text-2xl leading-8 font-semibold tracking-[-0.01em] text-foreground', note: '页面唯一主标题；中文标题实际行高 1.3' },
  { name: '页面标题', spec: '20 / 28 · 600', className: 'text-xl leading-7 font-semibold tracking-[-0.01em] text-foreground', note: '次级标题。页头默认用上面的 28，元信息用 13' },
  { name: '区块标题', spec: '16 / 24 · 600', className: 'text-lg leading-6 font-semibold text-foreground', note: '分区标题、卡片标题' },
  { name: '正文', spec: '13 / 21 · 400', className: 'text-sm leading-[1.6] text-foreground', note: '正文与摘要，限宽 40 汉字；14/22 是目标值' },
  { name: '次要', spec: '13 / 20 · 400', className: 'text-xs leading-5 text-muted-foreground', note: '时间戳、来源、辅助说明' },
  { name: '标签', spec: '12 / 16 · 500', className: 'text-2xs leading-4 font-medium tracking-[0.02em] text-muted-foreground', note: '字段标签、表头、徽标' },
  { name: '表格单元格', spec: '13 / 20 · 400', className: 'text-xs leading-5 text-foreground', note: '数据行 44、清单行与表头 40' },
  { name: '数值大号', spec: '28 / 36 · 600', className: 'text-3xl leading-9 font-semibold tracking-[-0.01em] tabular-nums text-foreground', note: '关键指标，等宽数字' },
  { name: '等宽数字', spec: '13 / 21 · 500 mono', className: 'font-mono text-sm leading-[1.6] font-medium tabular-nums text-foreground', note: '所有计数、分钟、百分比' },
  { name: '控件', spec: '14 / 20 · 500', className: 'text-[14px] leading-5 font-medium text-foreground', note: '按钮、输入框、下拉的唯一字号；不在正文阶梯里' },
];

const CJK = '把目标拆成可执行的阶段与任务';
const EN = 'Ship the smallest useful version this week';
const NUM = '128 项 / 36 小时 / 87.5%';

export function StyleGuidePage() {
  return (
    <PageContainer
      title="文字样张"
    >
      <div className="flex flex-col gap-12">
        <section className="flex flex-col gap-4">
          <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">外壳</h2>
          <p className="m-0 text-sm text-muted-foreground">侧栏保持安静。对象页用标题、一行事实和下划线页签，强调色只标当前项。</p>
          <div className="border-b border-[var(--gr-hairline)]">
            <div className="flex">
              <span className="inline-flex h-9 items-center border-b-2 border-[var(--gr-accent)] px-3 text-[14px] leading-5 font-medium text-foreground">
                概览
              </span>
              <span className="inline-flex h-9 items-center border-b-2 border-transparent px-3 text-[14px] leading-5 text-muted-foreground">
                阶段任务
              </span>
            </div>
          </div>
          <EmptyState
            bordered={false}
            title="还没有要做的事"
            description="先给一个任务加上今天的期限。"
            result="到期之后，它会出现在今天清单里。"
          />
        </section>

        <section className="flex flex-col gap-6">
          <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">字号样张</h2>
          <div className="grid gap-6 border-t border-border pt-6 md:grid-cols-2">
            {SAMPLES.map((sample) => (
              <div key={sample.name} className="flex flex-col gap-3" data-sample={sample.name}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="gr-label">{sample.name}</span>
                  <span className="gr-micro font-mono tabular-nums">{sample.spec}</span>
                </div>
                <div className={sample.className}>{CJK}</div>
                <div className={sample.className}>{EN}</div>
                <div className={sample.className}>{NUM}</div>
                <p className="gr-secondary m-0">{sample.note}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-6">
          <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">表格单元格</h2>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-xs leading-5">
              <thead>
                <tr className="border-b border-border">
                  <th className="h-10 px-3 py-2.5 text-left text-2xs font-medium tracking-[0.02em] text-muted-foreground">任务</th>
                  <th className="h-10 px-3 py-2.5 text-right text-2xs font-medium tracking-[0.02em] text-muted-foreground">预计分钟</th>
                  <th className="h-10 px-3 py-2.5 text-right text-2xs font-medium tracking-[0.02em] text-muted-foreground">进度</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['命令行工具入门', 45, '100%'],
                  ['写一个批量重命名脚本', 90, '40%'],
                  ['复习字典与集合', 30, '0%'],
                ].map((row) => (
                  <tr key={String(row[0])} className="h-10 border-b border-border last:border-0">
                    <td className="px-3 py-2.5 text-left text-foreground">{row[0]}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground">{row[1]}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground">{row[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-col gap-6">
          <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">同屏三档：主 / 次 / 辅</h2>
          <div className="grid gap-6 border-t border-border pt-6 md:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-3">
              <span className="gr-label">主</span>
              <p className="m-0 text-2xl leading-8 font-semibold tracking-[-0.01em] text-foreground">本周把第一个脚本跑通</p>
              <p className="gr-measure m-0 text-sm leading-[1.6] text-foreground">
                完成条件写清楚，只留一个“记录执行”的主操作；其余动作收进行尾菜单。
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <span className="gr-label">次</span>
              <p className="m-0 text-lg leading-6 font-semibold text-foreground">阶段 2 · 项目实战</p>
              <p className="m-0 text-3xl leading-9 font-semibold tabular-nums text-foreground">62%</p>
              <span className="gr-secondary">辅：2 天前更新 · 来源：初始计划</span>
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="m-0 text-lg leading-6 font-semibold text-foreground">中英文与数字的间隙</h2>
          <p className="gr-measure m-0 text-sm leading-[1.6] text-foreground">
            用 text-autospace 自动留出 1/4 字空隙：第 3 阶段有 5 个任务，预计 150 分钟。英文术语写成 PATCH /tasks/42，括号不与汉字相贴。
          </p>
          <p className="gr-measure m-0 text-sm leading-[1.6] text-foreground">
            对照行（无自动间隙）：第3阶段有5个任务，预计150分钟。
          </p>
        </section>
      </div>
    </PageContainer>
  );
}
