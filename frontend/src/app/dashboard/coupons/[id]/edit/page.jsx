"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { ArrowLeft, Loader2, AlertCircle } from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import CouponForm from "@/app/dashboard/_components/CouponForm";
import { useToastContext } from "@/app/dashboard/_components/Toaster";
import { couponsService } from "@/app/dashboard/_lib/services";

export default function EditCouponPage() {
  const params = useParams();
  const router = useRouter();
  const toast = useToastContext();
  const { mutate } = useSWRConfig();
  const id = params?.id;

  const { data: coupon, error, isLoading } = useSWR(
    id ? ["coupon-detail", id] : null,
    () => couponsService.get(id),
    { revalidateOnFocus: false }
  );

  const handleUpdate = async (payload) => {
    try {
      const result = await couponsService.update(id, payload);
      await mutate((key) => Array.isArray(key) && key[0] === couponsService._basePath);
      await mutate(["coupon-detail", id], result, false);
      toast.success("Updated successfully");
      router.push("/dashboard/coupons");
      return result;
    } catch (err) {
      toast.error(err?.message || "Operation failed");
      throw err;
    }
  };

  return (
    <Container
      title={coupon?.code ? `Edit Coupon: ${coupon.code}` : "Edit Coupon"}
      description="Update coupon configuration, active period, and applicable products"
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
        {isLoading ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#00694C]" />
            <span className="text-xs font-medium">Loading coupon details...</span>
          </div>
        ) : error || !coupon ? (
          <div className="bg-white rounded-2xl border border-red-200 shadow-sm p-8 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              {error?.message || "Coupon not found"}
            </p>
            <Link
              href="/dashboard/coupons"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00694C] text-white text-xs font-bold hover:bg-[#085041] no-underline"
            >
              <ArrowLeft size={14} /> Return to Coupons
            </Link>
          </div>
        ) : (
          <CouponForm
            key={coupon.id}
            initial={coupon}
            onSubmit={handleUpdate}
            submitLabel="Update"
          />
        )}
      </div>
    </Container>
  );
}
