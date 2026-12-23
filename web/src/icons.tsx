import { Activity, FileCode2, GitCommitHorizontal, Server, Tag, UserRound, type LucideIcon } from 'lucide-react'
import type { NodeType, Verdict } from './report'

export const NODE_ICON: Record<NodeType, LucideIcon> = { account: UserRound, commit: GitCommitHorizontal, file: FileCode2, version: Tag, behavior: Activity, host: Server }

export const VerdictTag = ({ verdict }: { verdict: Verdict }) => <strong className={`tag ${verdict.toLowerCase()}`}>{verdict}</strong>
