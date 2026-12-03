import React, { useId, useState } from 'react';

export interface ValidatedFormProps extends Omit<React.FormHTMLAttributes<HTMLFormElement>, 'onSubmit'> {
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
}

/**
 * Canonical product form. Native constraint rules remain the source of field
 * validity, but browser popups are replaced by an accessible inline summary.
 * Server-side validation remains mandatory for every persisted operation.
 */
export function ValidatedForm({
  children,
  onSubmit,
  onInputCapture,
  className,
  ...props
}: ValidatedFormProps) {
  const summaryId = useId();
  const [validationMessage, setValidationMessage] = useState<string | null>(null);

  const handleSubmit: React.FormEventHandler<HTMLFormElement> = (event) => {
    const form = event.currentTarget;
    if (!form.checkValidity()) {
      event.preventDefault();
      setValidationMessage('Please review the highlighted fields and complete any required information.');
      const invalidFields = Array.from(form.querySelectorAll<HTMLElement>(':invalid'));
      for (const field of invalidFields) {
        field.setAttribute('aria-invalid', 'true');
        const describedBy = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        if (!describedBy.includes(summaryId)) describedBy.push(summaryId);
        field.setAttribute('aria-describedby', describedBy.join(' '));
      }
      invalidFields[0]?.focus();
      return;
    }

    setValidationMessage(null);
    form.querySelectorAll<HTMLElement>('[aria-invalid="true"]').forEach((field) => {
      field.removeAttribute('aria-invalid');
      const describedBy = (field.getAttribute('aria-describedby') || '')
        .split(/\s+/).filter((id) => id && id !== summaryId);
      if (describedBy.length) field.setAttribute('aria-describedby', describedBy.join(' '));
      else field.removeAttribute('aria-describedby');
    });
    onSubmit?.(event);
  };

  const handleInputCapture: React.InputEventHandler<HTMLFormElement> = (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) {
      if (target.checkValidity()) {
        target.removeAttribute('aria-invalid');
        const describedBy = (target.getAttribute('aria-describedby') || '')
          .split(/\s+/).filter((id) => id && id !== summaryId);
        if (describedBy.length) target.setAttribute('aria-describedby', describedBy.join(' '));
        else target.removeAttribute('aria-describedby');
      }
    }
    onInputCapture?.(event);
  };

  return (
    <form {...props} className={className} noValidate onSubmit={handleSubmit} onInputCapture={handleInputCapture}>
      {validationMessage && (
        <div
          id={summaryId}
          role="alert"
          tabIndex={-1}
          className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800"
        >
          {validationMessage}
        </div>
      )}
      {children}
    </form>
  );
}
