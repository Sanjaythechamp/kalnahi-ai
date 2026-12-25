import './globals.css';
export const metadata = {
  title: 'kalNahi AI',
  description: 'Delegate a task, review the plan and track the result.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
