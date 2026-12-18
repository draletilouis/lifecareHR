"use client";
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  Toast,
  ToastTitle,
  useToastController,
} from "@fluentui/react-components";
import { auth, ApiError } from "@/lib/api";
import { TOASTER_ID } from "@/app/providers";

const MIN = 10;

function usePasswordForm() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  function check() {
    const e: Record<string, string> = {};
    if (password.length < MIN) e.password = `Use at least ${MIN} characters.`;
    else if (password !== confirm) e.confirm = "The passwords do not match.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }
  function reset() {
    setPassword("");
    setConfirm("");
    setErrors({});
  }
  return { password, setPassword, confirm, setConfirm, errors, setErrors, busy, setBusy, check, reset };
}

/** The signed-in user changes their own password. Other browsers are signed out. */
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const f = usePasswordForm();
  const [current, setCurrent] = useState("");
  const { dispatchToast } = useToastController(TOASTER_ID);

  function close() {
    f.reset();
    setCurrent("");
    onOpenChange(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.check()) return;
    f.setBusy(true);
    try {
      await auth.changePassword(current, f.password);
      dispatchToast(
        <Toast>
          <ToastTitle>Your password was changed. Other devices have been signed out.</ToastTitle>
        </Toast>,
        { intent: "success" },
      );
      close();
    } catch (err) {
      const field = err instanceof ApiError && err.field === "current" ? "current" : "password";
      f.setErrors({ [field]: (err as Error).message });
    } finally {
      f.setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(_e, d) => (d.open ? onOpenChange(true) : close())}>
      <DialogSurface>
        <form onSubmit={submit}>
          <DialogBody>
            <DialogTitle>Change password</DialogTitle>
            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <Field label="Current password" validationMessage={f.errors.current} required>
                <Input type="password" autoComplete="current-password" value={current} onChange={(_e, d) => setCurrent(d.value)} autoFocus />
              </Field>
              <Field label="New password" hint={`At least ${MIN} characters.`} validationMessage={f.errors.password} required>
                <Input type="password" autoComplete="new-password" value={f.password} onChange={(_e, d) => f.setPassword(d.value)} />
              </Field>
              <Field label="Repeat new password" validationMessage={f.errors.confirm} required>
                <Input type="password" autoComplete="new-password" value={f.confirm} onChange={(_e, d) => f.setConfirm(d.value)} />
              </Field>
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" type="submit" disabled={f.busy}>
                Change password
              </Button>
              <Button onClick={close}>Cancel</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

/** An administrator sets a user's password. The user is signed out everywhere. */
export function SetPasswordDialog({
  open,
  onOpenChange,
  userId,
  userLabel,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  userId: string;
  userLabel: string;
}) {
  const f = usePasswordForm();
  const { dispatchToast } = useToastController(TOASTER_ID);

  function close() {
    f.reset();
    onOpenChange(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.check()) return;
    f.setBusy(true);
    try {
      await auth.setUserPassword(userId, f.password);
      dispatchToast(
        <Toast>
          <ToastTitle>{`Password set for ${userLabel}. Give it to them in person.`}</ToastTitle>
        </Toast>,
        { intent: "success" },
      );
      close();
    } catch (err) {
      f.setErrors({ password: (err as Error).message });
    } finally {
      f.setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(_e, d) => (d.open ? onOpenChange(true) : close())}>
      <DialogSurface>
        <form onSubmit={submit}>
          <DialogBody>
            <DialogTitle>Set password for {userLabel}</DialogTitle>
            <DialogContent style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <Field label="New password" hint={`At least ${MIN} characters. The user is signed out on every device.`} validationMessage={f.errors.password} required>
                <Input type="password" autoComplete="new-password" value={f.password} onChange={(_e, d) => f.setPassword(d.value)} autoFocus />
              </Field>
              <Field label="Repeat new password" validationMessage={f.errors.confirm} required>
                <Input type="password" autoComplete="new-password" value={f.confirm} onChange={(_e, d) => f.setConfirm(d.value)} />
              </Field>
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" type="submit" disabled={f.busy}>
                Set password
              </Button>
              <Button onClick={close}>Cancel</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}
