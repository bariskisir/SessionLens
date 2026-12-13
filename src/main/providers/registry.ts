import { AlibabaProvider } from './apiKey/AlibabaProvider'
import { ChutesProvider } from './apiKey/ChutesProvider'
import { CodebuffProvider } from './apiKey/CodebuffProvider'
import { CommandCodeProvider } from './apiKey/CommandCodeProvider'
import { CopilotProvider } from './apiKey/CopilotProvider'
import { CrofProvider } from './apiKey/CrofProvider'
import { DeepgramProvider } from './apiKey/DeepgramProvider'
import { DeepSeekProvider } from './apiKey/DeepSeekProvider'
import { ElevenLabsProvider } from './apiKey/ElevenLabsProvider'
import { KiloProvider } from './apiKey/KiloProvider'
import { MiniMaxProvider } from './apiKey/MiniMaxProvider'
import { MoonshotProvider } from './apiKey/MoonshotProvider'
import { OpenAIProvider } from './apiKey/OpenAIProvider'
import { OpenRouterProvider } from './apiKey/OpenRouterProvider'
import { PoeProvider } from './apiKey/PoeProvider'
import { RefuselessProvider } from './apiKey/RefuselessProvider'
import { SyntheticProvider } from './apiKey/SyntheticProvider'
import { VeniceProvider } from './apiKey/VeniceProvider'
import { WarpProvider } from './apiKey/WarpProvider'
import { ZaiProvider } from './apiKey/ZaiProvider'
import { ZenMuxProvider } from './apiKey/ZenMuxProvider'
import type { Provider } from './core/Provider'
import { AntigravityAuthStore } from './oauth/antigravity/AntigravityAuthStore'
import { AntigravityProvider } from './oauth/antigravity/AntigravityProvider'
import { ClaudeAuthStore } from './oauth/claude/ClaudeAuthStore'
import { ClaudeProvider } from './oauth/claude/ClaudeProvider'
import { CodexAuthStore } from './oauth/codex/CodexAuthStore'
import { CodexProvider } from './oauth/codex/CodexProvider'

export const createProviderRegistry = (): Provider[] => [
  new CodexProvider(new CodexAuthStore()),
  new ClaudeProvider(new ClaudeAuthStore()),
  new AntigravityProvider(new AntigravityAuthStore()),
  new DeepSeekProvider(),
  new OpenRouterProvider(),
  new CommandCodeProvider(),
  new CopilotProvider(),
  new WarpProvider(),
  new SyntheticProvider(),
  new ChutesProvider(),
  new ZaiProvider(),
  new ElevenLabsProvider(),
  new AlibabaProvider(),
  new MiniMaxProvider(),
  new KiloProvider(),
  new CodebuffProvider(),
  new OpenAIProvider(),
  new VeniceProvider(),
  new ZenMuxProvider(),
  new CrofProvider(),
  new MoonshotProvider(),
  new PoeProvider(),
  new DeepgramProvider(),
  new RefuselessProvider(),
]
