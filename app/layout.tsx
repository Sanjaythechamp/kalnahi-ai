import { Anek_Devanagari, Anek_Latin } from 'next/font/google';
import './globals.css';
// One family drawn across both scripts, because Hindi and English share a sentence here.
const latin = Anek_Latin({ subsets: ['latin'], display: 'swap', variable: '--font-latin' });
const deva = Anek_Devanagari({ subsets: ['devanagari'], display: 'swap', variable: '--font-deva' });
export const metadata = {
  title: 'kalNahi AI',
  description: 'Delegate a task, review the plan and track the result.',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={latin.variable + ' ' + deva.variable}>
      <body>{children}</body>
    </html>
  );
}
