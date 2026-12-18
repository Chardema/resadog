import { DISNEY_COMPARISON } from "@/lib/disney-pages/comparison";
import type { RouteLocale } from "@/lib/route-locale";

// Tableau HTML sémantique (caption, th scope) : lisible par les moteurs et les
// assistants IA sans JavaScript. La version française reste traduisible par le
// LanguageProvider (disneyComparisonDictionary) ; les pages dédiées EN, ES et DE
// sont déjà écrites dans leur langue.
export function DisneyComparisonTable({ locale, title }: { locale: RouteLocale; title: string }) {
  const table = DISNEY_COMPARISON[locale];

  return (
    <section data-no-translate={locale === "fr" ? undefined : true} className="container mx-auto px-6 py-12">
      <h2 className="text-2xl font-bold text-gray-950 sm:text-3xl">{title}</h2>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-orange-100 bg-white shadow-sm">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <caption className="sr-only">{table.caption}</caption>
          <thead>
            <tr className="bg-orange-50/70">
              {table.headers.map((header, index) => (
                <th
                  key={header}
                  scope="col"
                  className={index === 2 ? "px-4 py-3 font-bold text-emerald-900" : "px-4 py-3 font-bold text-gray-900"}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map(([criterion, kennel, lapatte]) => (
              <tr key={criterion} className="border-t border-gray-100 align-top">
                <th scope="row" className="px-4 py-3 font-semibold text-gray-900">{criterion}</th>
                <td className="px-4 py-3 text-gray-600">{kennel}</td>
                <td className="px-4 py-3 font-semibold text-emerald-900">{lapatte}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 max-w-3xl text-xs leading-5 text-gray-500">{table.note}</p>
    </section>
  );
}
