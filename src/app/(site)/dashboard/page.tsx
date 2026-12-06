"use client";

import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, Suspense } from "react";
import confetti from "canvas-confetti";
import { PawPrint } from "lucide-react";
import {
  ACTIVE_BOOKING_STATUSES,
  ClientDashboardView,
  DashboardLoading,
  type DashboardBooking as Booking,
  type DashboardData,
} from "@/components/dashboard/ClientDashboardView";

function isUpcomingBooking(booking: Booking, now: Date) {
  const endDate = new Date(booking.endDate);
  return ACTIVE_BOOKING_STATUSES.includes(booking.status as (typeof ACTIVE_BOOKING_STATUSES)[number])
    && endDate >= now;
}

function DashboardContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [data, setData] = useState<DashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showSubscriptionSuccess, setShowSubscriptionSuccess] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    if (status === "unauthenticated") {
      router.push("/auth/signin");
    } else if (status === "authenticated") {
      fetchDashboardData(controller.signal);
    }

    return () => controller.abort();
  }, [status, router]);

  useEffect(() => {
    if (searchParams.get("subscription") === "success") {
      setShowSubscriptionSuccess(true);
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 },
      });

      let attempts = 0;
      const interval = setInterval(async () => {
        attempts++;
        await fetch("/api/stripe/check-subscription");
        await fetchDashboardData();
        if (attempts >= 5) {
          clearInterval(interval);
          router.replace("/dashboard");
        }
      }, 2000);

      return () => clearInterval(interval);
    }
  }, [searchParams, router]);

  const fetchDashboardData = async (signal?: AbortSignal) => {
    try {
      const [bookingsRes, subRes] = await Promise.all([
        fetch("/api/bookings", { signal }),
        fetch("/api/user/subscription", { signal }),
      ]);

      if (bookingsRes.ok && subRes.ok) {
        const bookingsData = await bookingsRes.json();
        const subData = await subRes.json();
        const bookings: Booking[] = Array.isArray(bookingsData.bookings) ? bookingsData.bookings : [];
        const now = new Date();

        const upcomingBookings = bookings
          .filter((booking) => isUpcomingBooking(booking, now))
          .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

        const completedBookings = bookings.filter((booking) => booking.status === "COMPLETED");

        setData({
          upcomingBookings,
          loyalty: subData.loyalty,
          subscription: subData.subscription,
          currentPeriodEnd: subData.currentPeriodEnd,
          cancellationEffectiveAt: subData.cancellationEffectiveAt,
          cancelAtPeriodEnd: subData.cancelAtPeriodEnd,
          stats: {
            completedBookings: completedBookings.length,
            totalSpent: subData.totalSpent || 0,
            nextBookingCount: upcomingBookings.length,
          },
        });
      }
    } catch (error) {
      if (!signal?.aborted) {
        console.error("Erreur chargement dashboard:", error);
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (status === "loading" || isLoading) {
    return <DashboardLoading />;
  }

  return (
    <ClientDashboardView
      data={data}
      userName={session?.user?.name}
      showSubscriptionSuccess={showSubscriptionSuccess}
      onCloseSubscriptionSuccess={() => setShowSubscriptionSuccess(false)}
    />
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#FDFbf7]"><PawPrint className="h-12 w-12 animate-bounce text-orange-500" /></div>}>
      <DashboardContent />
    </Suspense>
  );
}
