import { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LOCALE_LABELS, LOCALES, type Locale, t, useLocale } from "@/lib/i18n";

/** Language picker; the choice is stored per browser and re-renders every `t()` consumer. */
export function LocaleSwitcher({ className }: { className?: string }) {
  const [locale, setLocale] = useLocale();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <Select
      value={locale}
      onValueChange={(value) => setLocale(value as Locale)}
      disabled={!mounted}
    >
      <SelectTrigger className={className} aria-label={t("common.language", undefined, locale)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LOCALES.map((code) => (
          <SelectItem key={code} value={code}>
            {LOCALE_LABELS[code]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
