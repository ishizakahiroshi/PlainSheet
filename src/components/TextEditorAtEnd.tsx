import {
  GridCellKind,
  TextCellEntry,
  type GridCell,
  type ProvideEditorComponent,
} from "@glideapps/glide-data-grid";

export const TextEditorAtEnd: ProvideEditorComponent<GridCell> = ({ value, onChange }) => {
  if (value.kind !== GridCellKind.Text) {
    return null;
  }
  return (
    <TextCellEntry
      highlight={false}
      autoFocus
      altNewline={true}
      value={value.data}
      onChange={(event) =>
        onChange({
          ...value,
          data: event.target.value,
        })
      }
    />
  );
};
