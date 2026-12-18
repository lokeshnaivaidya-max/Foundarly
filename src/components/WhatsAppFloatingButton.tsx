import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { WHATSAPP_CONTACT, getWhatsAppChatUrl } from '@/config/whatsapp';

/**
 * Official WhatsApp SVG icon (speech bubble with handset silhouette).
 */
function WhatsAppIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M16.003 3.2C8.934 3.2 3.2 8.933 3.2 16c0 2.416.673 4.773 1.946 6.817L3.12 29.04l6.39-1.978A12.74 12.74 0 0 0 16.003 28.8C23.07 28.8 28.8 23.067 28.8 16c0-7.067-5.73-12.8-12.797-12.8Zm7.445 18.08c-.312.878-1.816 1.678-2.517 1.78-.644.095-1.458.135-2.353-.15-.543-.173-1.24-.402-2.132-.787-3.75-1.619-6.2-5.397-6.386-5.646-.187-.25-1.524-2.028-1.524-3.868 0-1.84.962-2.744 1.304-3.118.342-.374.747-.468.996-.468.25 0 .498.002.716.013.23.012.538-.087.841.642.312.747 1.059 2.587 1.152 2.774.094.187.156.405.031.654-.124.25-.187.405-.374.623-.187.218-.393.487-.561.654-.187.187-.381.39-.164.764.218.374.968 1.598 2.079 2.588 1.428 1.273 2.633 1.668 3.007 1.855.374.187.592.156.81-.093.218-.25.934-1.09 1.183-1.464.25-.374.499-.312.841-.187.343.124 2.178 1.028 2.552 1.215.374.187.623.28.716.436.094.156.094.904-.218 1.782Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Independent floating WhatsApp contact button positioned neatly above
 * the Foundarly chatbot launcher at the bottom-right corner.
 */
export default function WhatsAppFloatingButton() {
  const whatsappUrl = getWhatsAppChatUrl();
  const label = `Chat with ${WHATSAPP_CONTACT.name} on WhatsApp`;

  return (
    <div className="fixed bottom-[68px] right-4 sm:bottom-[92px] sm:right-5 md:bottom-[96px] md:right-6 z-40">
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            data-testid="whatsapp-floating-button"
            className="group relative flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-white shadow-lg shadow-[#25D366]/30 hover:shadow-xl hover:shadow-[#25D366]/45 transition-all duration-200 hover:scale-105 active:scale-95 motion-reduce:transition-none motion-reduce:hover:scale-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2"
          >
            <WhatsAppIcon className="w-6 h-6 sm:w-7 sm:h-7 transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none" />
          </a>
        </TooltipTrigger>
        <TooltipContent
          side="left"
          sideOffset={10}
          className="bg-card text-foreground border border-border shadow-lg text-xs font-medium px-3 py-1.5"
        >
          <p>Chat with {WHATSAPP_CONTACT.name} on WhatsApp</p>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
