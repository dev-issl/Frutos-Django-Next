"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { ArrowLeft } from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import CouponForm from "@/app/dashboard/_components/CouponForm";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import { couponsService } from "@/app/dashboard/_lib/services";

export default function CreateCouponPage() {
  const router = useRouter();
  const toast = useToastContext();
  const { mutate } = useSWRConfig();

  const handleCreate = async (payload) => {
    try {
      const result = await couponsService.create(payload);
      await mutate((key) => Array.isArray(key) && key[0] === couponsService._basePath);
      toast.success("Created successfully");
      router.push("/dashboard/coupons");
      return result;
    } catch (err) {
      toast.error(err?.message || "Operation failed");
      throw err;
    }
  };

  return (
    <Container
      title="Add Coupon"
      description="Create a new discount coupon"
      actions={
        <Link
          href="/dashboard/coupons"
          className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-sm transition-colors no-underline whitespace-nowrap"
        >
          <ArrowLeft size={14} /> Back to Coupons
        </Link>
      }
    >
      <div className="w-full min-w-0">
        <CouponForm onSubmit={handleCreate} submitLabel="Create" />
      </div>
    </Container>
  );
}
