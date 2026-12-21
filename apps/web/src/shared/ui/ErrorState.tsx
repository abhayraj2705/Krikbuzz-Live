interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg bg-red-950/40 p-4 text-red-100">
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-md bg-red-100 px-4 font-medium text-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-100"
      >
        Try again
      </button>
    </div>
  );
}
