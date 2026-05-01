import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useLibraryCreatorStore } from "@/features/boomflow/stores/library-creator-store";
import type { LibraryCreatorStep } from "@/features/boomflow/types";
import { StepPackageSelect } from "./step-package-select";
import { StepDimensions } from "./step-dimensions";
import { StepPinDefinition } from "./step-pin-definition";
import { StepPreviewGenerate } from "./step-preview-generate";
import { SearchFlow } from "./search-flow";
import { AiRecognizeFlow } from "./ai-recognize-flow";

const WIZARD_STEPS: { key: LibraryCreatorStep; labelKey: string }[] = [
  { key: "package-select", labelKey: "package" },
  { key: "dimensions", labelKey: "dimensions" },
  { key: "pin-definition", labelKey: "pins" },
  { key: "preview-generate", labelKey: "generate" },
];

export function LibraryCreatorView() {
  const { t } = useTranslation("library-creator");
  const searchComingSoon = false;
  const aiComingSoon = false;
  const currentStep = useLibraryCreatorStore((s) => s.currentStep);
  const currentEntry = useLibraryCreatorStore((s) => s.currentEntry);
  const setStep = useLibraryCreatorStore((s) => s.setStep);
  const setEntry = useLibraryCreatorStore((s) => s.setEntry);
  const reset = useLibraryCreatorStore((s) => s.reset);
  const busy = useLibraryCreatorStore((s) => s.busy);

  const handleEntryManual = useCallback(() => {
    setStep("package-select");
  }, [setStep]);

  const handleEntrySearch = useCallback(() => {
    setEntry("search");
    setStep("package-select");
  }, [setEntry, setStep]);

  const handleEntryAi = useCallback(() => {
    setEntry("ai");
    setStep("package-select");
  }, [setEntry, setStep]);

  const currentStepIndex = WIZARD_STEPS.findIndex((s) => s.key === currentStep);

  const handleBack = useCallback(() => {
    if (currentStepIndex <= 0) {
      setStep("entry");
      return;
    }
    setStep(WIZARD_STEPS[currentStepIndex - 1].key);
  }, [currentStepIndex, setStep]);

  const handleNext = useCallback(() => {
    if (currentStepIndex < WIZARD_STEPS.length - 1) {
      setStep(WIZARD_STEPS[currentStepIndex + 1].key);
    }
  }, [currentStepIndex, setStep]);

  // Entry screen
  if (currentStep === "entry") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t("chooseCreationMethod")}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <EntryCard
            title={t("searchOnline")}
            description={
              searchComingSoon
                ? t("stillMigrating")
                : t("searchOnlineDesc")
            }
            iconLucide="Search"
            iconHuge="Search01Icon"
            iconRemix="RiSearchLine"
            comingSoon={searchComingSoon}
            onClick={handleEntrySearch}
          />
          <EntryCard
            title={t("aiRecognition")}
            description={
              aiComingSoon
                ? t("stillMigrating")
                : t("aiRecognitionDesc")
            }
            iconLucide="Brain"
            iconHuge="AiBeautifyIcon"
            iconRemix="RiRobot2Line"
            comingSoon={aiComingSoon}
            onClick={handleEntryAi}
          />
          <EntryCard
            title={t("manualParameters")}
            description={t("manualParametersDesc")}
            iconLucide="PenTool"
            iconHuge="Edit02Icon"
            iconRemix="RiEdit2Line"
            onClick={handleEntryManual}
          />
        </div>
      </div>
    );
  }

  // Search flow (self-contained, not a multi-step wizard)
  if (currentEntry === "search") {
    return <SearchFlow onBack={() => { setStep("entry"); setEntry("manual"); }} />;
  }

  // AI recognition flow
  if (currentEntry === "ai") {
    return <AiRecognizeFlow onBack={() => { setStep("entry"); setEntry("manual"); }} />;
  }

  // Wizard view
  return (
    <Card>
      <CardContent className="space-y-4">
        {/* Step indicator */}
        <div className="flex items-center gap-1">
          {WIZARD_STEPS.map((step, i) => (
            <div key={step.key} className="flex items-center">
              {i > 0 && (
                <div
                  className={cn(
                    "mx-1 h-px w-6",
                    i <= currentStepIndex ? "bg-primary" : "bg-border"
                  )}
                />
              )}
              <button
                type="button"
                onClick={() => !busy && i <= currentStepIndex && setStep(step.key)}
                disabled={busy || i > currentStepIndex}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  i === currentStepIndex
                    ? "bg-primary text-primary-foreground"
                    : i < currentStepIndex
                      ? "bg-primary/10 text-primary hover:bg-primary/20"
                      : "bg-muted text-muted-foreground"
                )}
              >
                <span className="flex size-4 items-center justify-center rounded-full text-[10px]">
                  {i < currentStepIndex ? "\u2713" : i + 1}
                </span>
                {t(step.labelKey)}
              </button>
            </div>
          ))}

          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={reset} disabled={busy}>
            <IconPlaceholder lucide="RotateCcw" hugeicons="ArrowReloadHorizontalIcon" remixicon="RiRefreshLine" />
            {t("reset")}
          </Button>
        </div>

        {/* Step content */}
        {currentStep === "package-select" && <StepPackageSelect />}
        {currentStep === "dimensions" && <StepDimensions />}
        {currentStep === "pin-definition" && <StepPinDefinition />}
        {currentStep === "preview-generate" && <StepPreviewGenerate />}
      </CardContent>

      {/* Navigation footer — always visible, outside scrollable content */}
      <div className="border-t px-6 py-3 flex justify-between">
        <Button
          variant="outline"
          onClick={handleBack}
          disabled={busy}
        >
          <IconPlaceholder lucide="ChevronLeft" hugeicons="ArrowLeft01Icon" remixicon="RiArrowLeftSLine" />
          {currentStepIndex <= 0 ? t("backToEntry") : t("back")}
        </Button>

        {currentStepIndex < WIZARD_STEPS.length - 1 && (
          <Button
            onClick={handleNext}
            disabled={busy}
          >
            {t("next")}
            <IconPlaceholder lucide="ChevronRight" hugeicons="ArrowRight01Icon" remixicon="RiArrowRightSLine" />
          </Button>
        )}
      </div>
    </Card>
  );
}

function EntryCard({
  title,
  description,
  iconLucide,
  iconHuge,
  iconRemix,
  comingSoon,
  onClick,
}: {
  title: string;
  description: string;
  iconLucide: string;
  iconHuge: string;
  iconRemix: string;
  comingSoon?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation("library-creator");
  return (
    <Card
      className={cn(
        "transition-colors",
        !comingSoon && "cursor-pointer hover:border-primary/50",
        comingSoon && "opacity-75"
      )}
      onClick={comingSoon ? undefined : onClick}
    >
      <CardContent className="flex flex-col items-center gap-2 p-4 text-center">
        <IconPlaceholder
          lucide={iconLucide}
          hugeicons={iconHuge}
          remixicon={iconRemix}
          className="size-8 text-muted-foreground"
        />
        <div>
          <p className="text-sm font-medium">
            {title}
            {comingSoon && (
              <Badge variant="secondary" className="ml-1.5 text-[10px]">{t("soon")}</Badge>
            )}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </CardContent>
    </Card>
  );
}
