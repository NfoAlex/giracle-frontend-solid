import { useParams } from "@solidjs/router";
import {
  IconFileFilled,
  IconInfoCircle,
  IconSquareRoundedX,
} from "@tabler/icons-solidjs";
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert.tsx";
import { Button } from "~/components/ui/button.tsx";
import { Card } from "~/components/ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog.tsx";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "~/components/ui/hover-card.tsx";
import { ProgressCircle } from "~/components/ui/progress-circle.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip.tsx";
import { storeServerinfo } from "~/stores/Serverinfo.store.ts";
import ConvertSizeToHumanSize from "~/utils/ConvertSizeToHumanSize.ts";

export default function FileUploadPreview(props: {
  file: File;
  dataSetter: (files: string) => void;
  /** アップロード開始/終了を親へ通知する */
  onUploadingChange: (uploading: boolean) => void;
  onRemove?: (fileIdBinded: string, fileName: string) => void;
}) {
  const params = useParams();
  const [progress, setProgress] = createSignal(0);
  const [result, setResult] = createSignal<
    "" | "SUCCESS" | "内部エラー" | `error::${string}`
  >("");
  const [openFileNameCard, setOpenFileNameCard] = createSignal(false);
  const [previewUrl, setPreviewUrl] = createSignal<string>("");
  const [open, setOpen] = createSignal(false); //エラー表示ダイアログ用
  let fileIdBinded = "";
  let xhr = new XMLHttpRequest(); //onCleanupでのabort用に外スコープへ保持
  //アップロード中かどうか。完了とクリーンアップの二重通知を防ぐため親ではなく子で持つ
  let uploading = false;

  const markUploading = (next: boolean) => {
    if (uploading === next) return;
    uploading = next;
    props.onUploadingChange(next);
  };

  /**
   * ファイルをアップロードする
   */
  const uploadFile = async () => {
    //console.log("FileUploadPreview :: uploadFile : props.file->", props.file, " : params.channelId->", params.channelId);

    //ファイルサイズが大きすぎる場合はモーダルを表示して終了
    if (props.file.size >= storeServerinfo.MessageMaxFileSize) {
      markUploading(false);
      setResult("error::ファイルサイズが大きすぎます");
      setOpen(true);
      return;
    }

    //画像ファイルならプレビュー用のURLを生成
    if (props.file.type.startsWith("image/")) {
      setPreviewUrl(URL.createObjectURL(props.file));
    }

    //アップロードするデータフォームオブジェクト生成
    const formData = new FormData();
    //送信者情報とディレクトリを付与
    formData.append("channelId", params.channelId!);
    //ファイルそのものを内包
    formData.append("file", props.file);

    //アップロード用のXHRを置き換え
    xhr = new XMLHttpRequest();
    //アップロード状況追跡用
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        //アップロード状況を更新する
        setProgress(Math.round((event.loaded / event.total) * 100));
        /*
        if (progress % 10 === 0)
          console.log("FileChip :: uploadIt : progress->", progress);
        */
      }
    });

    //アップロードの結果用
    xhr.addEventListener("load", () => {
      markUploading(false);
      //削除でabortされた後の応答は無視（送信データに混入させない）
      if (xhr.status === 0) return;

      if (xhr.status === 200) {
        //console.log("FileUploadPreview :: uploadFile : 成功!->", xhr.responseText);
        const result: { result: string; data: { fileId: { id: string } } } =
          JSON.parse(xhr.responseText);
        //結果がちゃんと取れているなら親コンポにファイルIdを渡す
        if (result.data !== undefined) {
          props.dataSetter(result.data.fileId.id);
          //手元の変数にも保存（親コンポーネントのonRemove関数用）
          fileIdBinded = result.data.fileId.id;
          setResult("SUCCESS");
        } else {
          //エラーとして設定
          console.error(
            "FileUploadPreview :: uploadFile : 結果が取れていない->",
            result,
          );
          setResult(`error::${xhr.responseText}`);
        }
      } else {
        console.error(
          "FileUploadPreview :: uploadFile : 失敗...->",
          xhr.statusText,
          xhr.responseText,
        );
        if (xhr.responseText === "File size is too large") {
          setResult("error::ファイルサイズが大きすぎます");
          return;
        }
        setResult(`error::エラー:${xhr.responseText}`);
      }
    });

    //失敗系の終端でもアップロード中フラグを解除する
    xhr.addEventListener("error", () => markUploading(false));
    xhr.addEventListener("abort", () => markUploading(false));
    xhr.addEventListener("timeout", () => markUploading(false));

    //アップロード先のURLを指定
    xhr.open("POST", "/api/message/file/upload");
    //アップロードする
    xhr.send(formData);
  };

  onMount(() => {
    markUploading(true);
    uploadFile();
  });
  onCleanup(() => {
    markUploading(false);
    //完了前削除ならアップロード中断（応答時にIDが親へ渡るのを防ぐ）
    xhr?.abort();
    if (previewUrl()) {
      URL.revokeObjectURL(previewUrl());
    }
  });

  return (
    <div class="w-48 h-48 overflow-hidden">
      {/* エラー表示用ダイアログ */}
      <Dialog open={open()} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ファイルアップロードに失敗</DialogTitle>
            <DialogDescription class="pt-2">
              <p>
                {result().startsWith("error::")
                  ? result().substring("error::".length)
                  : "不明なエラーが発生しました。"}
              </p>
              <Show when={result() === "error::ファイルサイズが大きすぎます"}>
                <br />
                <Alert>
                  <IconInfoCircle />
                  <AlertTitle>ファイルサイズ制限について</AlertTitle>
                  <AlertDescription>
                    このコミュニティではファイルサイズの制限は
                    {ConvertSizeToHumanSize(storeServerinfo.MessageMaxFileSize)}
                    と設定されています。
                  </AlertDescription>
                </Alert>
              </Show>
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>

      <Card class={"py-2 h-full w-full flex flex-col gap-1"}>
        {/* 画像のプレビューかファイルアイコンの表示 */}
        <div class="px-2 grow flex justify-center items-center">
          {props.file.type.startsWith("image/") ? (
            <img
              src={previewUrl()}
              class={"rounded object-cover max-h-28 max-w-full"}
              alt={props.file.name}
            />
          ) : (
            <span class="my-auto mx-auto">
              <IconFileFilled class="w-16 h-16" />
            </span>
          )}
        </div>

        <span class="border-b-2"></span>

        <span class="px-2 w-full shrink-0 flex items-center gap-1 truncate">
          {/* アップロードの進捗か結果表示 */}
          <span
            class="shrink-0 grow-0 text-sm w-4 h-4 text-center"
            style="font-family: 'consolas'"
          >
            {result() === "" && (
              <ProgressCircle value={progress()} class="w-4 h-4 mx-auto" />
            )}
            {result() === "SUCCESS" && "✅"}
            {
              //エラー表示
              result().startsWith("error::") && (
                <Tooltip placement="top">
                  <TooltipTrigger>
                    <span onClick={() => setOpen(true)}>⛔</span>
                  </TooltipTrigger>
                  <TooltipContent>
                    {result().substring("error::".length)}
                  </TooltipContent>
                </Tooltip>
              )
            }
          </span>

          {/* ファイル名表示 */}
          <div class="shrink truncate">
            <HoverCard
              open={openFileNameCard()}
              onOpenChange={setOpenFileNameCard}
            >
              <HoverCardTrigger>
                <p
                  onClick={() => setOpenFileNameCard(true)}
                  class="text-sm truncate"
                >
                  {props.file.name}
                </p>
              </HoverCardTrigger>
              <HoverCardContent>{props.file.name}</HoverCardContent>
            </HoverCard>
          </div>

          {/* 削除ボタン */}
          <Button
            onClick={() =>
              props.onRemove && props.onRemove(fileIdBinded, props.file.name)
            }
            size={"icon"}
            variant={"ghost"}
            class={"ml-auto shrink-0"}
          >
            <IconSquareRoundedX />
          </Button>
        </span>
      </Card>
    </div>
  );
}
