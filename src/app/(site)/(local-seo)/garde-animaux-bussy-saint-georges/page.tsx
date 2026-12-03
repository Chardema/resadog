import { getLocalSeoMetadata, LocalSeoPage } from "../_components/LocalSeoPage";

// Page publique statique, régénérée au plus toutes les heures (ISR).
export const revalidate = 3600;

const slug = "garde-animaux-bussy-saint-georges";

export const metadata = getLocalSeoMetadata(slug);

export default function Page() {
  return <LocalSeoPage slug={slug} />;
}
