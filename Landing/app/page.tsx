import {
  ArrowRightIcon,
  Stamp,
  Calculator,
  FileOutput,
  Route,
  Shapes,
  Package,
  CircuitBoard,
  ReceiptText,
  LibraryBig,
  SquarePen,
  Workflow,
  Zap,
  Shield,
  Monitor,
} from "lucide-react";

import BoomFlowLogo from "@/components/logos/boomflow";
import { Badge } from "@/components/ui/badge";
import { Item, ItemDescription, ItemIcon, ItemTitle } from "@/components/ui/item";
import { Section } from "@/components/ui/section";
import Navbar from "@/components/sections/navbar/default";
import Hero from "@/components/sections/hero/default";
import Stats from "@/components/sections/stats/default";
import CTA from "@/components/sections/cta/default";
import FAQ from "@/components/sections/faq/default";
import FooterSection from "@/components/sections/footer/default";

export default function Page() {
  return (
    <>
      <Navbar
        logo={<BoomFlowLogo className="size-6" />}
        name="BoomFlow"
        homeUrl="/"
        mobileLinks={[
          { text: "功能特性", href: "#features" },
          { text: "工具一览", href: "#tools" },
          { text: "常见问题", href: "#faq" },
        ]}
        actions={[
          {
            text: "下载 BoomFlow",
            href: "/download",
            variant: "default",
            iconRight: <ArrowRightIcon className="size-4" />,
            isButton: true,
          },
        ]}
        showNavigation={false}
        showModeToggle
      />

      <Hero
        title="让 PCB 设计效率起飞"
        description="BoomFlow 是面向 Cadence Allegro 和 OrCAD Capture 的桌面工具集。通过可视化界面与桥接机制，将 SKILL 脚本能力工程化，降低工具使用门槛。"
        badge={
          <Badge variant="outline" className="animate-appear">
            <span className="text-muted-foreground">
              基于 Tauri 构建的轻量桌面应用
            </span>
          </Badge>
        }
        buttons={[
          {
            href: "/download",
            text: "下载 BoomFlow",
            variant: "default",
          },
          {
            href: "#features",
            text: "功能特性",
            variant: "glow",
          },
        ]}
        mockup={false}
      />

      <Section id="features">
        <div className="max-w-container mx-auto flex flex-col items-center gap-6 sm:gap-20">
          <h2 className="max-w-[560px] text-center text-3xl leading-tight font-semibold sm:text-5xl sm:leading-tight">
            为工程师量身打造
          </h2>
          <div className="grid auto-rows-fr grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-4">
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Zap className="size-5 stroke-1" />
                </ItemIcon>
                一键桥接
              </ItemTitle>
              <ItemDescription>
                自动发现 Allegro / Capture 进程，通过 TCP
                桥接与 EDA 工具实时通信
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Monitor className="size-5 stroke-1" />
                </ItemIcon>
                可视化操作
              </ItemTitle>
              <ItemDescription>
                直观的桌面 UI 替代手动编写 SKILL
                脚本，所见即所得
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Shield className="size-5 stroke-1" />
                </ItemIcon>
                OTA 自动更新
              </ItemTitle>
              <ItemDescription>
                内置增量更新机制，始终使用最新版本的工具和功能
              </ItemDescription>
            </Item>
          </div>
        </div>
      </Section>

      <Section id="tools">
        <div className="max-w-container mx-auto flex flex-col items-center gap-6 sm:gap-20">
          <h2 className="max-w-[560px] text-center text-3xl leading-tight font-semibold sm:text-5xl sm:leading-tight">
            工具一览
          </h2>
          <div className="grid auto-rows-fr grid-cols-2 gap-0 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Stamp className="size-5 stroke-1" />
                </ItemIcon>
                Silk Import
              </ItemTitle>
              <ItemDescription>
                丝印文本转 BMP 或直接导入 BMP 文件
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Calculator className="size-5 stroke-1" />
                </ItemIcon>
                Calculator
              </ItemTitle>
              <ItemDescription>
                常用 PCB 数值换算工具
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <FileOutput className="size-5 stroke-1" />
                </ItemIcon>
                Export Symbol
              </ItemTitle>
              <ItemDescription>
                从 Allegro 导出封装和符号
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Route className="size-5 stroke-1" />
                </ItemIcon>
                Auto Via
              </ItemTitle>
              <ItemDescription>
                在网络上自动放置过孔
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Shapes className="size-5 stroke-1" />
                </ItemIcon>
                Add Dynamic Shape
              </ItemTitle>
              <ItemDescription>
                自动添加动态铜皮区域
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Package className="size-5 stroke-1" />
                </ItemIcon>
                Create Pad
              </ItemTitle>
              <ItemDescription>
                创建自定义焊盘定义
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <CircuitBoard className="size-5 stroke-1" />
                </ItemIcon>
                Library Creator
              </ItemTitle>
              <ItemDescription>
                从参数创建原理图符号和 PCB 封装
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <ReceiptText className="size-5 stroke-1" />
                </ItemIcon>
                Capture BOM
              </ItemTitle>
              <ItemDescription>
                从 OrCAD Capture 读取并导出 BOM
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <LibraryBig className="size-5 stroke-1" />
                </ItemIcon>
                Component Library
              </ItemTitle>
              <ItemDescription>
                从共享元件库搜索和放置器件
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <SquarePen className="size-5 stroke-1" />
                </ItemIcon>
                Capture Reannotate
              </ItemTitle>
              <ItemDescription>
                按原理图页面重新标注位号
              </ItemDescription>
            </Item>
            <Item>
              <ItemTitle className="flex items-center gap-2">
                <ItemIcon>
                  <Workflow className="size-5 stroke-1" />
                </ItemIcon>
                Off-Page Connector
              </ItemTitle>
              <ItemDescription>
                预览和添加命名网络的页间连接符
              </ItemDescription>
            </Item>
          </div>
        </div>
      </Section>

      <Stats
        items={[
          {
            label: "支持",
            value: 11,
            suffix: "+",
            description: "个专业 PCB 设计工具",
          },
          {
            label: "覆盖",
            value: 2,
            description: "大 EDA 平台：Allegro & Capture",
          },
          {
            label: "基于",
            value: "Tauri",
            description: "构建，内存占用远低于 Electron",
          },
          {
            label: "支持",
            value: "OTA",
            description: "自动增量更新，始终保持最新",
          },
        ]}
      />

      <FAQ
        title="常见问题"
        items={[
          {
            question: "BoomFlow 支持哪些 EDA 工具？",
            answer: (
              <p className="text-muted-foreground mb-4 max-w-[640px] text-balance">
                BoomFlow 支持 Cadence Allegro 和 OrCAD Capture。Allegro
                侧提供 PCB 编辑相关的工具（丝印导入、自动过孔、焊盘创建等），Capture
                侧提供原理图相关的工具（BOM 导出、元件库搜索、位号重新标注等）。
              </p>
            ),
          },
          {
            question: "需要什么环境才能运行？",
            answer: (
              <>
                <p className="text-muted-foreground mb-4 max-w-[640px] text-balance">
                  需要 Windows 10/11 操作系统，以及 Cadence Allegro 或 OrCAD
                  Capture 的安装。首次使用时进入设置页面，配置或自动检测 Allegro
                  和 Capture 的可执行文件路径即可。
                </p>
              </>
            ),
          },
          {
            question: "BoomFlow 与直接编写 SKILL 脚本有什么区别？",
            answer: (
              <p className="text-muted-foreground mb-4 max-w-[600px]">
                BoomFlow 将常用的 SKILL 脚本封装为图形化工具，通过 TCP
                桥接自动与 EDA 工具通信。你不再需要手动编写、加载和调试 SKILL
                脚本，只需在 UI 中点击操作即可完成同样的工作。
              </p>
            ),
          },
          {
            question: "如何更新到最新版本？",
            answer: (
              <p className="text-muted-foreground mb-4 max-w-[600px]">
                BoomFlow 内置了 OTA
                自动更新机制。当有新版本发布时，应用会自动检测并提示更新，你也可以在设置中手动检查更新。更新采用增量方式，下载量小、速度快。
              </p>
            ),
          },
          {
            question: "BoomFlow 是免费的吗？",
            answer: (
              <p className="text-muted-foreground mb-4 max-w-[600px]">
                BoomFlow 可以免费下载和使用。如果在使用过程中遇到问题或有功能建议，欢迎通过下载页面提供的联系方式与我们沟通。
              </p>
            ),
          },
        ]}
      />

      <CTA
        title="立即体验 BoomFlow"
        buttons={[
          {
            href: "/download",
            text: "下载 BoomFlow",
            variant: "default",
          },
        ]}
      />

      <FooterSection
        logo={<BoomFlowLogo className="size-6" />}
        name="BoomFlow"
        columns={[
          {
            title: "产品",
            links: [
              { text: "下载", href: "/download" },
              { text: "更新日志", href: "/download" },
            ],
          },
          {
            title: "资源",
            links: [
              { text: "SKILL 手册", href: "/#faq" },
              { text: "常见问题", href: "/#faq" },
            ],
          },
          {
            title: "支持",
            links: [
              { text: "反馈建议", href: "/#faq" },
              { text: "联系我们", href: "/#faq" },
            ],
          },
        ]}
        copyright="© 2025 BoomFlow. All rights reserved."
        policies={[]}
        showModeToggle={false}
      />
    </>
  );
}
