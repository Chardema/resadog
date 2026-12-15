"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";

export const ResidentCatsNotice = ({ compact = false }: { compact?: boolean }) => {
  const { t } = useLanguage();

  return (
    <div
      role="note"
      className={`flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 text-sky-950 ${compact ? "px-4 py-3" : "p-5"}`}
    >
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-xl shadow-sm" aria-hidden="true">
        🐈
      </div>
      <div>
        <p className="font-bold">{t("Deux chats vivent avec nous")}</p>
        <p className="mt-1 text-sm leading-6 text-sky-900">
          {t("Pour la garderie et l'hébergement, la compatibilité est prise en compte. Si la cohabitation avec votre animal n'est pas sereine, nos chats restent dans un espace séparé.")}
        </p>
      </div>
    </div>
  );
};
