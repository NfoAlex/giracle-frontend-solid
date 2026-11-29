import { IconTrash } from "@tabler/icons-solidjs";
import { createSignal } from "solid-js";
import { api } from "~/api/index.ts";
import { Label } from "~/components/ui/label.tsx";
import type { IChannel } from "~/types/Channel.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.tsx";

export default function DeleteChannel(props: {
  fetchChannels: () => void;
  channel: Pick<IChannel, "id" | "name">;
}) {
  const [open, setOpen] = createSignal(false); //ダイアログの開閉

  /**
   * チャンネル削除
   */
  const deleteChannel = () => {
    api.channel
      .delete({ channelId: props.channel.id })
      .then((_) => {
        //console.log("DeleteChannel :: deleteChannel :: r ->", r);
        setOpen(false); //ダイアログを閉じる
        props.fetchChannels(); //チャンネル一覧を再取得
      })
      .catch((err) => {
        console.error("DeleteChannel :: deleteChannel :: err ->", err);
      });
  };

  return (
    <Dialog open={open()} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>チャンネルの削除</DialogTitle>
        <DialogDescription class="flex flex-col gap-4">
          次のチャンネルを本当に削除しますか？
          <p class={"text-center text-3xl font-bold"}>{props.channel.name}</p>
        </DialogDescription>
        <DialogFooter class={"flex items-center gap-2"}>
          <Label>ダブルクリックで削除</Label>
          <Button
            ondblclick={deleteChannel}
            type="submit"
            variant={"destructive"}
          >
            削除する
          </Button>
        </DialogFooter>
      </DialogContent>
      <DialogTrigger>
        <Button variant={"destructive"}>
          <IconTrash /> 削除
        </Button>
      </DialogTrigger>
    </Dialog>
  );
}
