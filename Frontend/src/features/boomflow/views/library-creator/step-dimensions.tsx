import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useLibraryCreatorStore } from "@/features/boomflow/stores/library-creator-store";

export function StepDimensions() {
  const { t } = useTranslation("library-creator");
  const selectedTemplate = useLibraryCreatorStore((s) => s.selectedTemplate);
  const pinCount = useLibraryCreatorStore((s) => s.pinCount);
  const bodyLengthMm = useLibraryCreatorStore((s) => s.bodyLengthMm);
  const bodyWidthMm = useLibraryCreatorStore((s) => s.bodyWidthMm);
  const padLengthMm = useLibraryCreatorStore((s) => s.padLengthMm);
  const padWidthMm = useLibraryCreatorStore((s) => s.padWidthMm);
  const pitchMm = useLibraryCreatorStore((s) => s.pitchMm);
  const padSpacingMm = useLibraryCreatorStore((s) => s.padSpacingMm);
  const soldermaskExpansionMm = useLibraryCreatorStore((s) => s.soldermaskExpansionMm);
  const hasExposedPad = useLibraryCreatorStore((s) => s.hasExposedPad);
  const exposedPadLengthMm = useLibraryCreatorStore((s) => s.exposedPadLengthMm);
  const exposedPadWidthMm = useLibraryCreatorStore((s) => s.exposedPadWidthMm);
  const setPinCount = useLibraryCreatorStore((s) => s.setPinCount);
  const setDimension = useLibraryCreatorStore((s) => s.setDimension);

  const isPassive = selectedTemplate?.family === "passive";

  const handleNumberChange = (key: string, value: string) => {
    const num = parseFloat(value);
    if (!isNaN(num)) {
      setDimension(key, num);
    }
  };

  return (
    <div className="space-y-4">
      {selectedTemplate && (
        <p className="text-sm text-muted-foreground">
          {t("templateLabel")} <span className="font-medium text-foreground">{selectedTemplate.name}</span>
          {" "}({selectedTemplate.pinArrangement})
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="dim-pincount">{t("pinCount")}</Label>
        <Input
          id="dim-pincount"
          type="number"
          min={1}
          step={1}
          value={pinCount}
          onChange={(e) => setPinCount(parseInt(e.target.value, 10) || 2)}
          disabled={isPassive}
        />
        {isPassive && (
          <p className="text-xs text-muted-foreground">{t("passiveFixed2Pins")}</p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <DimensionField
          id="dim-bodylength"
          label={t("bodyLength")}
          value={bodyLengthMm}
          onChange={(v) => handleNumberChange("bodyLengthMm", v)}
        />
        <DimensionField
          id="dim-bodywidth"
          label={t("bodyWidth")}
          value={bodyWidthMm}
          onChange={(v) => handleNumberChange("bodyWidthMm", v)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <DimensionField
          id="dim-padlength"
          label={t("padLength")}
          value={padLengthMm}
          onChange={(v) => handleNumberChange("padLengthMm", v)}
        />
        <DimensionField
          id="dim-padwidth"
          label={t("padWidth")}
          value={padWidthMm}
          onChange={(v) => handleNumberChange("padWidthMm", v)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <DimensionField
          id="dim-pitch"
          label={t("pitch")}
          value={pitchMm}
          onChange={(v) => handleNumberChange("pitchMm", v)}
        />
        <DimensionField
          id="dim-padspacing"
          label={t("padSpacing")}
          value={padSpacingMm}
          onChange={(v) => handleNumberChange("padSpacingMm", v)}
        />
      </div>

      <DimensionField
        id="dim-soldermask"
        label={t("soldermaskExpansion")}
        value={soldermaskExpansionMm}
        onChange={(v) => handleNumberChange("soldermaskExpansionMm", v)}
      />

      <div className="flex items-center space-x-2">
        <Checkbox
          id="dim-exposedpad"
          checked={hasExposedPad}
          onCheckedChange={(checked) => {
            setDimension("hasExposedPad", Boolean(checked));
          }}
        />
        <Label htmlFor="dim-exposedpad" className="cursor-pointer font-normal">
          {t("hasExposedPad")}
        </Label>
      </div>

      {hasExposedPad && (
        <div className="grid gap-4 sm:grid-cols-2">
          <DimensionField
            id="dim-ep-length"
            label={t("exposedPadLength")}
            value={exposedPadLengthMm}
            onChange={(v) => handleNumberChange("exposedPadLengthMm", v)}
          />
          <DimensionField
            id="dim-ep-width"
            label={t("exposedPadWidth")}
            value={exposedPadWidthMm}
            onChange={(v) => handleNumberChange("exposedPadWidthMm", v)}
          />
        </div>
      )}
    </div>
  );
}

function DimensionField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        step="0.01"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
