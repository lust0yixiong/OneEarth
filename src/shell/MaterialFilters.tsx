// Groups and ordering come from the source. Do not renumber citations after sorting.
export function MaterialFilters({
  full,
  query,
  search,
  kind,
  filter,
  sorted,
  sort,
  kinds,
  study = false,
}: {
  full: boolean;
  query: string;
  search: (text: string) => void;
  kind: string;
  filter: (type: string) => void;
  sorted: boolean;
  sort: (sort: boolean) => void;
  kinds: string[];
  study?: boolean;
}) {
  return (
    <div className="result-filter">
      {full && (
        <input
          type="search"
          aria-label="筛选关联资料"
          placeholder={study ? "标题、DOI 或编号" : "筛选标题或来源"}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {full && kinds.length > 1 && (
        <select
          aria-label={study ? "资料来源" : "材料类型"}
          value={kind}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">全部</option>
          {kinds.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      )}
      <button onClick={() => sort(!sorted)}>{sorted ? "恢复原序" : study ? "标题排序" : "按类型排列"}</button>
      {(query || kind) && (
        <button
          onClick={() => {
            search("");
            filter("");
          }}
        >
          清空筛选
        </button>
      )}
    </div>
  );
}
