"use client";

import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BookingHistoryView, type HistoryBooking as Booking } from "@/components/dashboard/BookingHistoryView";

export default function HistoryPage() {
  const { status } = useSession();
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<string>("all");
  const [bookingToCancel, setBookingToCancel] = useState<Booking | null>(null);
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState("");

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/signin");
    } else if (status === "authenticated") {
      fetchBookings();
    }
  }, [status, router]);

  const fetchBookings = async () => {
    try {
      const res = await fetch("/api/bookings");
      if (res.ok) {
        const data = await res.json();
        setBookings(data.bookings || []);
      }
    } catch (error) {
      console.error("Erreur chargement historique:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const cancelBooking = async () => {
    if (!bookingToCancel || !cancelConfirmed) return;
    setCancelLoading(true);
    setCancelError("");
    try {
      const response = await fetch(`/api/bookings/${bookingToCancel.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Annulation impossible");
      setBookingToCancel(null);
      setCancelConfirmed(false);
      await fetchBookings();
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : "Erreur de connexion");
    } finally {
      setCancelLoading(false);
    }
  };

  if (status === "loading" || isLoading) {
    return (
      <div className="min-h-screen bg-[#FDFbf7] flex items-center justify-center">
        <div className="text-6xl animate-bounce">🐾</div>
      </div>
    );
  }

  return (
    <BookingHistoryView
      bookings={bookings}
      filter={filter}
      onFilterChange={setFilter}
      bookingToCancel={bookingToCancel}
      cancelConfirmed={cancelConfirmed}
      cancelLoading={cancelLoading}
      cancelError={cancelError}
      onAskCancel={(booking) => {
        setBookingToCancel(booking);
        setCancelConfirmed(false);
        setCancelError("");
      }}
      onCancelConfirmedChange={setCancelConfirmed}
      onConfirmCancel={cancelBooking}
      onCloseCancel={() => setBookingToCancel(null)}
    />
  );
}
