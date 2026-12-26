interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 border-l-4 border-leather bg-white p-4 text-ink">
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-sm border border-ink px-4 font-medium text-ink hover:bg-ink hover:text-page"
      >
        Try again
      </button>
    </div>
  );
}
