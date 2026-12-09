import { Link } from 'react-router';
import { PageContainer } from '@/components/PageContainer';
import { Button } from '@/components/ui/button';
import { StatusTag } from '@/components/StatusTag';

const typeScale = [
  ['页面标题', 28], ['内容标题', 24], ['分区标题', 20],
  ['任务名称', 16], ['正文与辅助说明', 13], ['字段标签', 12],
] as const;
const surfaces = [
  ['页面背景', '--gr-canvas'], ['内容表面', '--gr-surface'],
  ['导航选中', '--gr-selected'], ['交互强调', '--gr-accent'],
] as const;

export function StyleGuidePage() {
  return (
    <PageContainer title="界面样式" meta="颜色、字号与控件随当前主题显示。">
      <div className="studio-specimens">
        <section><h2>颜色与表面</h2><ul className="studio-swatches">
          {surfaces.map(([label, token]) => <li key={token}><i style={{ background: `var(${token})` }} /><strong>{label}</strong><code>{token}</code></li>)}
        </ul></section>
        <section><h2>字号</h2><dl className="studio-type-scale">
          {typeScale.map(([name, px]) => <div key={px}><dt style={{ fontSize: px }}>{name}</dt><dd>{px} px</dd></div>)}
        </dl></section>
        <section><h2>任务状态</h2><div className="flex flex-wrap gap-2"><StatusTag tone="todo">待办</StatusTag>
          <StatusTag tone="progress">进行中</StatusTag><StatusTag tone="blocked">受阻</StatusTag><StatusTag tone="done">已完成</StatusTag></div></section>
        <section><h2>操作层级</h2><div className="flex flex-wrap gap-2">
          <Button asChild><Link to="/goals/new">新建目标</Link></Button>
          <Button variant="outline" asChild><Link to="/goals">查看我的目标</Link></Button>
          <Button variant="ghost" asChild><Link to="/today">回到今天</Link></Button>
        </div></section>
      </div>
    </PageContainer>
  );
}
