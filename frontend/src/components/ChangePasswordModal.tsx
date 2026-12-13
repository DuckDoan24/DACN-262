import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authApi, errorMessage } from "@/lib/api";

const fieldCls =
  "mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-[#08101d] px-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-cyan-500";

export default function ChangePasswordModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [err, setErr] = useState("");
  const [success, setSuccess] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirmation: confirmPassword,
      }),
    onSuccess: (res) => {
      setErr("");
      setSuccess(res.message || "Đổi mật khẩu thành công!");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      window.setTimeout(() => {
        setSuccess("");
        onOpenChange(false);
      }, 1200);
    },
    onError: (error) => {
      setSuccess("");
      setErr(errorMessage(error));
    },
  });

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    setSuccess("");
    if (newPassword.length < 6) {
      setErr("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (newPassword === currentPassword) {
      setErr("Mật khẩu mới không được trùng với mật khẩu hiện tại.");
      return;
    }
    mutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setErr("");
          setSuccess("");
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        overlayClassName="bg-[#020617]/80 backdrop-blur-[8px]"
        className="max-w-[440px] rounded-2xl border border-white/10 bg-[#0d1524] text-slate-100"
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-white">Đổi mật khẩu</DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Xác nhận mật khẩu hiện tại trước khi thiết lập mật khẩu mới.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="mt-2 space-y-4">
          <label className="block text-xs font-semibold text-slate-300">
            Mật khẩu hiện tại
            <input
              required
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu hiện tại"
              className={fieldCls}
            />
          </label>
          <label className="block text-xs font-semibold text-slate-300">
            Mật khẩu mới
            <input
              required
              type="password"
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 6 ký tự"
              className={fieldCls}
            />
          </label>
          <label className="block text-xs font-semibold text-slate-300">
            Xác nhận mật khẩu mới
            <input
              required
              type="password"
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className={fieldCls}
            />
          </label>

          {err && (
            <p role="alert" className="text-xs text-rose-400">
              {err}
            </p>
          )}
          {success && <p className="text-xs text-emerald-400">{success}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="h-9 rounded-lg border border-white/10 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="h-9 rounded-lg bg-cyan-400 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
            >
              {mutation.isPending ? "Đang lưu..." : "Cập nhật mật khẩu"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
