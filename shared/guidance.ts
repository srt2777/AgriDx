// Exact public destinations for the reviewed web references. Keep them outside the OEM source namespace.
const publicLinks = new Map<string, string>([
  ['TK-SM-J', 'http://agri.jl.gov.cn/gk/zdgk/202305/t20230525_3333965.html'],
  ['TK-SM-L', 'https://longling.gov.cn/info/9108/3947259.htm'],
  ['TK-SM-F', 'https://fyxfw.gov.cn/jxd/display.php?cid=166113&id=149322'],
  ['TK-SM-M', 'https://nyncj.mdj.gov.cn/mdjsnyncj/c100584/202508/c03_1014270.shtml'],
  ['TK-SM-H', 'http://hbnysy.hubei.gov.cn/bmdt/ztzl/nykjcs/njnykjcs/njjs/202511/t20251103_5803424.shtml'],
  ['TK-SM-G', 'https://njhs.moa.gov.cn/qcjxhtjxd/202306/t20230601_6429150.htm'],
  ['TK-SM-S', 'https://hse.gov.uk/agriculture/topics/machinery/safe-use-1.htm'],
  ['TK-SM-B', 'https://hse.gov.uk/agriculture/topics/maintenance-1.htm'],
  ['TK-SM-A', 'https://nyncj.mdj.gov.cn/mdjsnyncj/c100584/202608/c03_1057864.shtml'],
  ['TK-SM-X', 'http://nyncj.xa.gov.cn/nyfw/nync/nyzb/2036984341427920898.html'],
  ['TK-SM-Y', 'https://www.ynmh.gov.cn/mhz/fdzdgknr/bmfw/nczh/520006238.html'],
]);

export interface GuidanceCitation {
  id: string;
  title: string;
  section: string;
  url: string;
  retrievedAt: string;
}

export function isGuidanceCitation(value: unknown): value is GuidanceCitation {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.url === 'string' && publicLinks.get(v.id) === v.url &&
    typeof v.title === 'string' && !!v.title.trim() && typeof v.section === 'string' && !!v.section.trim() &&
    typeof v.retrievedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.retrievedAt);
}
