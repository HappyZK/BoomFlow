import {
  ArrowLeft,
  Monitor,
  Cpu,
  HardDrive,
  Zap,
  RefreshCw,
  Info,
  Clock,
  Code2,
  Rocket,
  CheckCircle2,
} from "lucide-react";

import type { Metadata } from "next";

import BoomFlowLogo from "@/components/logos/boomflow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import Navbar from "@/components/sections/navbar/default";
import FooterSection from "@/components/sections/footer/default";
import Glow from "@/components/ui/glow";

export const metadata: Metadata = {
  title: "BoomFlow - 即将推出",
  description: "BoomFlow 正在开发中，面向 Cadence Allegro 和 OrCAD Capture 的桌面工具集即将推出。",
};

export default function DownloadPage() {
  return (
    <>
      <Navbar
        logo={<BoomFlowLogo className="size-6" />}
        name="BoomFlow"
        homeUrl="/"
        mobileLinks={[
          { text: "返回首页", href: "/" },
          { text: "开发进度", href: "#download" },
          { text: "系统要求", href: "#requirements" },
        ]}
        actions={[
          {
            text: "返回首页",
            href: "/",
            variant: "ghost",
            icon: <ArrowLeft className="mr-2 size-4" />,
            isButton: true,
          },
        ]}
        showNavigation={false}
        showModeToggle
      />

      <Section className="fade-bottom overflow-hidden pb-16 sm:pb-24 md:pb-32">
        <div className="max-w-container mx-auto flex flex-col items-center gap-8 text-center sm:gap-12">
          <Badge variant="outline" className="animate-appear">
            <Clock className="size-3" />
            <span className="text-muted-foreground">
              开发中 · 即将推出
            </span>
          </Badge>

          <h1 className="animate-appear from-foreground to-foreground dark:to-muted-foreground relative z-10 inline-block bg-linear-to-r bg-clip-text text-4xl leading-tight font-semibold text-balance text-transparent drop-shadow-2xl sm:text-5xl sm:leading-tight">
            BoomFlow 即将推出
          </h1>

          <p className="text-md animate-appear text-muted-foreground relative z-10 max-w-[640px] font-medium text-balance opacity-0 delay-100 sm:text-lg">
            BoomFlow 正在积极开发中，基于 Tauri 构建的轻量桌面应用，
            将为你的 Cadence Allegro / OrCAD Capture 工作流提供强大支持。
          </p>

          <div className="animate-appear relative z-10 flex flex-col items-center gap-4 opacity-0 delay-300 sm:flex-row">
            <Button size="lg" disabled>
              <Rocket className="size-4" />
              敬请期待
            </Button>
            <span className="text-muted-foreground text-sm">
              Windows x64 · 开发完成后开放下载
            </span>
          </div>
        </div>
      </Section>

      <Section id="download" className="relative overflow-hidden">
        <Glow variant="center" className="animate-appear-zoom opacity-0 delay-700" />
        <div className="max-w-container relative z-10 mx-auto flex flex-col items-center gap-8">
          <h2 className="text-center text-3xl font-semibold sm:text-4xl">
            开发进度
          </h2>
          <div className="grid w-full max-w-[800px] grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="glass-2 border-border dark:border-border/15 flex flex-col gap-4 rounded-xl p-6">
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 flex size-10 items-center justify-center rounded-lg">
                  <Monitor className="text-primary size-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold">桌面应用</h3>
                  <p className="text-muted-foreground text-sm">
                    BoomFlow Desktop
                  </p>
                </div>
              </div>
              <div className="text-muted-foreground flex flex-col gap-2 text-sm">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-500" />
                  Tauri 框架搭建完成
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-500" />
                  EDA 进程桥接功能
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-500" />
                  OTA 更新机制
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-amber-500" />
                  工具集功能完善中
                </div>
              </div>
              <Button size="lg" className="mt-auto w-full" disabled>
                <Rocket className="size-4" />
                敬请期待
              </Button>
            </div>

            <div className="glass-2 border-border dark:border-border/15 flex flex-col gap-4 rounded-xl p-6">
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 flex size-10 items-center justify-center rounded-lg">
                  <Code2 className="text-primary size-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold">工具集模块</h3>
                  <p className="text-muted-foreground text-sm">
                    SKILL 脚本集成
                  </p>
                </div>
              </div>
              <div className="text-muted-foreground flex flex-col gap-2 text-sm">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-500" />
                  SKILL 脚本执行引擎
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-500" />
                  脚本管理与参数配置
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-amber-500" />
                  更多工具集成中
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-amber-500" />
                  用户界面优化中
                </div>
              </div>
              <Button size="lg" className="mt-auto w-full" variant="outline" disabled>
                <Rocket className="size-4" />
                敬请期待
              </Button>
            </div>
          </div>
        </div>
      </Section>

      <Section id="requirements">
        <div className="max-w-container mx-auto flex flex-col items-center gap-8">
          <h2 className="text-center text-3xl font-semibold sm:text-4xl">
            系统要求
          </h2>
          <div className="grid w-full max-w-[800px] grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="border-border dark:border-border/10 flex flex-col items-center gap-3 rounded-xl border p-6 text-center">
              <Cpu className="text-primary size-8" />
              <h3 className="font-semibold">操作系统</h3>
              <p className="text-muted-foreground text-sm">
                Windows 10 或 Windows 11（64 位）
              </p>
            </div>
            <div className="border-border dark:border-border/10 flex flex-col items-center gap-3 rounded-xl border p-6 text-center">
              <HardDrive className="text-primary size-8" />
              <h3 className="font-semibold">磁盘空间</h3>
              <p className="text-muted-foreground text-sm">
                至少 100 MB 可用空间
              </p>
            </div>
            <div className="border-border dark:border-border/10 flex flex-col items-center gap-3 rounded-xl border p-6 text-center">
              <Monitor className="text-primary size-8" />
              <h3 className="font-semibold">EDA 软件</h3>
              <p className="text-muted-foreground text-sm">
                Cadence Allegro 或 OrCAD Capture
              </p>
            </div>
          </div>
        </div>
      </Section>

      <Section className="relative overflow-hidden">
        <div className="max-w-container mx-auto flex flex-col items-center gap-8">
          <h2 className="text-center text-3xl font-semibold sm:text-4xl">
            为什么选择 BoomFlow
          </h2>
          <div className="grid w-full max-w-[800px] grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="border-border dark:border-border/10 flex flex-col gap-3 rounded-xl border p-6">
              <Zap className="text-primary size-6" />
              <h3 className="font-semibold">一键桥接</h3>
              <p className="text-muted-foreground text-sm">
                自动发现 EDA 进程，无需手动配置连接。
              </p>
            </div>
            <div className="border-border dark:border-border/10 flex flex-col gap-3 rounded-xl border p-6">
              <RefreshCw className="text-primary size-6" />
              <h3 className="font-semibold">OTA 更新</h3>
              <p className="text-muted-foreground text-sm">
                内置增量更新，始终使用最新版工具和功能。
              </p>
            </div>
            <div className="border-border dark:border-border/10 flex flex-col gap-3 rounded-xl border p-6">
              <Info className="text-primary size-6" />
              <h3 className="font-semibold">轻量运行</h3>
              <p className="text-muted-foreground text-sm">
                基于 Tauri 构建，内存占用远低于 Electron 应用。
              </p>
            </div>
          </div>
        </div>
      </Section>

      <Section>
        <div className="max-w-container mx-auto flex flex-col items-center gap-6 text-center">
          <div className="border-border dark:border-border/10 flex items-start gap-3 rounded-xl border p-5 text-left sm:max-w-[640px]">
            <Info className="text-primary mt-0.5 size-5 shrink-0" />
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">开发进展说明</h3>
              <p className="text-muted-foreground text-sm">
                BoomFlow 正在持续开发中，核心框架和基础功能已经就绪，更多工具模块正在逐步完善。
                我们会在开发完成后第一时间开放下载，并内置 OTA 自动更新机制，确保你能便捷地获取最新版本。
              </p>
            </div>
          </div>
        </div>
      </Section>

      <FooterSection
        logo={<BoomFlowLogo className="size-6" />}
        name="BoomFlow"
        columns={[
          {
            title: "产品",
            links: [
              { text: "首页", href: "/" },
              { text: "功能特性", href: "/#features" },
            ],
          },
          {
            title: "资源",
            links: [
              { text: "工具一览", href: "/#tools" },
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
