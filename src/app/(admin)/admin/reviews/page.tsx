"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

interface Review {
  id: string;
  source: string;
  author: string;
  rating: number;
  date: string;
  content: string;
  isActive: boolean;
  order: number;
}

interface AlloVoisinsData {
  rating: number | null;
  reviewCount: number | null;
  fetchedAt: string;
}

export default function AdminReviewsPage() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [alloData, setAlloData] = useState<AlloVoisinsData | null>(null);
  const [alloLoading, setAlloLoading] = useState(false);

  const [formData, setFormData] = useState({
    source: "ROVER" as string,
    author: "",
    rating: 5,
    date: "",
    content: "",
    order: 0,
  });

  useEffect(() => {
    fetchReviews();
  }, []);

  const fetchReviews = async () => {
    try {
      const res = await fetch("/api/admin/reviews");
      if (res.ok) {
        const data = await res.json();
        setReviews(data.reviews);
      }
    } catch (error) {
      console.error("Erreur:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const syncAlloVoisins = async () => {
    setAlloLoading(true);
    try {
      const res = await fetch("/api/admin/reviews/sync-allovoisins");
      if (res.ok) {
        const data = await res.json();
        setAlloData(data);
      }
    } catch (error) {
      console.error("Erreur sync:", error);
    } finally {
      setAlloLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });
      if (res.ok) {
        await fetchReviews();
        setShowForm(false);
        setFormData({ source: "ROVER", author: "", rating: 5, date: "", content: "", order: 0 });
      }
    } catch (error) {
      console.error("Erreur:", error);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (reviewId: string, isActive: boolean) => {
    await fetch("/api/admin/reviews", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewId, isActive: !isActive }),
    });
    await fetchReviews();
  };

  const deleteReview = async (reviewId: string) => {
    if (!confirm("Supprimer cet avis ?")) return;
    await fetch(`/api/admin/reviews?id=${reviewId}`, { method: "DELETE" });
    await fetchReviews();
  };

  const sourceColors: Record<string, string> = {
    ALLOVOISINS: "bg-blue-100 text-blue-800",
    ROVER: "bg-green-100 text-green-800",
    GOOGLE: "bg-red-100 text-red-800",
    WEBSITE: "bg-orange-100 text-orange-800",
  };

  if (isLoading) return <div className="p-8 text-center text-gray-500">Chargement...</div>;

  return (
    <div className="max-w-5xl p-4 sm:p-8">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-gray-900">Avis Clients</h1>
          <p className="text-gray-600">
            {reviews.length} avis au total · {reviews.filter(r => r.isActive).length} actifs · {reviews.filter(r => r.source === "ROVER").length} Rover · {reviews.filter(r => r.source === "ALLOVOISINS").length} AlloVoisins
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={syncAlloVoisins} disabled={alloLoading} className="rounded-xl">
            {alloLoading ? "Sync..." : "🔄 Sync AlloVoisins"}
          </Button>
          <Button onClick={() => setShowForm(!showForm)} className="rounded-xl bg-gray-900 hover:bg-orange-800">
            {showForm ? "Annuler" : "+ Ajouter un avis"}
          </Button>
        </div>
      </div>

      {/* AlloVoisins Stats */}
      {alloData && (() => {
        const alloInDb = reviews.filter(r => r.source === "ALLOVOISINS").length;
        const missing = (alloData.reviewCount || 0) - alloInDb;
        return (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-blue-50 border border-blue-200 rounded-2xl p-5 mb-6"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-4">
                <span className="text-3xl">⭐</span>
                <div>
                  <p className="font-bold text-blue-900">AlloVoisins : note {alloData.rating}/5</p>
                  <p className="text-sm text-blue-800">{alloData.reviewCount} avis sur AlloVoisins · {alloInDb} ajoutés ici</p>
                </div>
              </div>
              <p className="text-xs text-blue-800">Mis à jour : {new Date(alloData.fetchedAt).toLocaleString("fr-FR")}</p>
            </div>
            {missing > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/60 p-4">
                <div>
                  <p className="text-sm font-bold text-blue-800">Il manque {missing} avis AlloVoisins</p>
                  <p className="text-xs text-blue-800">Les textes ne sont pas récupérables automatiquement. Copiez-les depuis votre profil AlloVoisins.</p>
                </div>
                <button
                  onClick={() => {
                    setFormData(prev => ({ ...prev, source: "ALLOVOISINS", rating: 5 }));
                    setShowForm(true);
                  }}
                  className="bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-blue-800 flex-shrink-0"
                >
                  + Ajouter un avis AlloVoisins
                </button>
              </div>
            )}
            {missing <= 0 && (
              <div className="bg-green-50 rounded-xl p-3 text-center">
                <p className="text-sm font-bold text-green-800">✅ Tous les avis AlloVoisins sont synchronisés</p>
              </div>
            )}
          </motion.div>
        );
      })()}

      {/* Formulaire ajout */}
      {showForm && (
        <motion.form
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          onSubmit={handleCreate}
          className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm mb-8 space-y-4"
        >
          <h3 className="font-bold text-gray-900 text-lg">Nouvel avis</h3>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="review-source">Source</Label>
              <select
                id="review-source"
                value={formData.source}
                onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm"
              >
                <option value="ROVER">Rover</option>
                <option value="ALLOVOISINS">AlloVoisins</option>
                <option value="GOOGLE">Google</option>
                <option value="WEBSITE">Site web</option>
              </select>
            </div>
            <div>
              <Label htmlFor="review-author">Auteur</Label>
              <Input
                id="review-author"
                required
                value={formData.author}
                onChange={(e) => setFormData({ ...formData, author: e.target.value })}
                className="bg-gray-50 rounded-xl"
                placeholder="Prénom du client"
              />
            </div>
            <div>
              <Label id="review-rating">Note (1 à 5)</Label>
              <div role="group" aria-labelledby="review-rating" className="flex gap-1 mt-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setFormData({ ...formData, rating: n })}
                    aria-label={`${n} sur 5`}
                    aria-pressed={n === formData.rating}
                    className={`text-2xl transition-transform ${n <= formData.rating ? "text-amber-500 scale-110" : "text-gray-300"}`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label htmlFor="review-date">Date affichée</Label>
              <Input
                id="review-date"
                required
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                className="bg-gray-50 rounded-xl"
                placeholder="Ex: 14 août 2024"
              />
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="review-content">Contenu de l'avis</Label>
              <textarea
                id="review-content"
                required
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm min-h-[80px]"
                placeholder="Texte de l'avis..."
              />
            </div>
          </div>
          <Button type="submit" disabled={saving} className="bg-orange-800 hover:bg-orange-900 rounded-xl">
            {saving ? "Enregistrement..." : "Ajouter l'avis"}
          </Button>
        </motion.form>
      )}

      {/* Liste des avis */}
      <div className="space-y-3">
        {reviews.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-gray-100 text-center">
            <p className="text-6xl mb-4 grayscale opacity-50">💬</p>
            <p className="text-gray-600">Aucun avis. Ajoutez-en depuis Rover ou AlloVoisins.</p>
          </div>
        ) : (
          reviews.map((review) => (
            <motion.div
              key={review.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`rounded-2xl p-5 border shadow-sm flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap ${
                review.isActive ? "bg-white border-gray-100" : "border-gray-200 bg-gray-50"
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${sourceColors[review.source] || "bg-gray-100 text-gray-800"}`}>
                    {review.source}
                  </span>
                  <span className="text-sm font-bold text-gray-900">{review.author}</span>
                  <span className="text-xs text-gray-600">{review.date}</span>
                  <div className="flex gap-0.5" role="img" aria-label={`${review.rating} sur 5`}>
                    {[...Array(5)].map((_, i) => (
                      <span key={i} aria-hidden="true" className={`text-xs ${i < review.rating ? "text-amber-500" : "text-gray-300"}`}>★</span>
                    ))}
                  </div>
                </div>
                <p className="text-sm text-gray-700 italic truncate">&ldquo;{review.content}&rdquo;</p>
              </div>
              <div className="flex gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => toggleActive(review.id, review.isActive)}
                  aria-label={review.isActive ? `Masquer l'avis de ${review.author}` : `Afficher l'avis de ${review.author}`}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    review.isActive ? "bg-green-100 text-green-800 hover:bg-green-200" : "bg-gray-200 text-gray-800 hover:bg-gray-300"
                  }`}
                >
                  {review.isActive ? "Actif" : "Masqué"}
                </button>
                <button
                  type="button"
                  onClick={() => deleteReview(review.id)}
                  aria-label={`Supprimer l'avis de ${review.author}`}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100"
                >
                  <span aria-hidden="true">🗑️</span>
                </button>
              </div>
            </motion.div>
          ))
        )}
      </div>
    </div>
  );
}
