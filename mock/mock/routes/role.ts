import type { IRole } from "../../../src/types/Role.ts";
import { json, type MockRoute, NAME_MAX_LENGTH, obj, text } from "../http.ts";
import {
  calculateRoleLevel,
  compareRoleLevelToRole,
  getUserRoleLevel,
  roleById,
  userById,
  uuid,
} from "../store.ts";

const DEFAULT_ROLE_IDS = new Set(["HOST", "MEMBER", "BOT"]);

export const routes: MockRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/role\/search$/,
    handler: (ctx) => {
      const name = ctx.url.searchParams.get("name") ?? "";
      if (name === "") {
        text(ctx.res, 400, "Invalid name");
        return;
      }
      const lower = name.toLowerCase();
      const roles = ctx.store.roles.filter((r) =>
        r.name.toLowerCase().includes(lower),
      );
      json(ctx.res, "Role searched", roles);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/role\/list$/,
    handler: (ctx) => {
      json(ctx.res, "Role list", ctx.store.roles);
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/role\/create$/,
    roleTerm: "manageRole",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const roleName = typeof b.roleName === "string" ? b.roleName : "";
      if (roleName.length < 1 || roleName.length > NAME_MAX_LENGTH) {
        text(ctx.res, 400, "Invalid role name");
        return;
      }
      const rolePower = obj(b.rolePower);
      const power = {
        manageServer: rolePower.manageServer === true,
        manageChannel: rolePower.manageChannel === true,
        manageRole: rolePower.manageRole === true,
        manageUser: rolePower.manageUser === true,
        manageEmoji: rolePower.manageEmoji === true,
      };
      if (getUserRoleLevel(ctx.userId) <= calculateRoleLevel(power)) {
        text(ctx.res, 400, "Role power is too powerful");
        return;
      }
      if (ctx.store.roles.some((r) => r.name === roleName)) {
        text(ctx.res, 400, "Role name already exists");
        return;
      }
      const role: IRole = {
        id: uuid(),
        name: roleName,
        createdAt: new Date(),
        createdUserId: ctx.userId,
        color: "#99aab5",
        ...power,
      };
      ctx.store.roles.push(role);
      ctx.hub.broadcast("role::Created", role);
      json(ctx.res, "Role created", role);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/role\/update$/,
    roleTerm: "manageRole",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const roleId = String(b.roleId ?? "");
      if (roleId === "HOST") {
        text(ctx.res, 400, "You cannot update HOST role");
        return;
      }
      const role = roleById(roleId);
      if (role === undefined || !compareRoleLevelToRole(ctx.userId, roleId)) {
        text(ctx.res, 400, "Role level not enough or role not found");
        return;
      }
      const roleData = obj(b.roleData);
      const nextPower = {
        manageServer:
          typeof roleData.manageServer === "boolean"
            ? roleData.manageServer
            : role.manageServer,
        manageChannel:
          typeof roleData.manageChannel === "boolean"
            ? roleData.manageChannel
            : role.manageChannel,
        manageRole:
          typeof roleData.manageRole === "boolean"
            ? roleData.manageRole
            : role.manageRole,
        manageUser:
          typeof roleData.manageUser === "boolean"
            ? roleData.manageUser
            : role.manageUser,
        manageEmoji:
          typeof roleData.manageEmoji === "boolean"
            ? roleData.manageEmoji
            : role.manageEmoji,
      };
      if (getUserRoleLevel(ctx.userId) <= calculateRoleLevel(nextPower)) {
        text(ctx.res, 400, "Role power is too powerful");
        return;
      }
      if (typeof roleData.name === "string") {
        if (
          roleData.name.length < 2 ||
          roleData.name.length > NAME_MAX_LENGTH
        ) {
          text(ctx.res, 400, "Invalid role name");
          return;
        }
        role.name = roleData.name;
      }
      if (typeof roleData.color === "string") role.color = roleData.color;
      Object.assign(role, nextPower);
      ctx.hub.broadcast("role::Updated", role);
      json(ctx.res, "Role updated", role);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/role\/link$/,
    roleTerm: "manageRole",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const userId = String(b.userId ?? "");
      const roleId = String(b.roleId ?? "");
      if (DEFAULT_ROLE_IDS.has(roleId)) {
        text(ctx.res, 400, "You cannot link default role");
        return;
      }
      if (!compareRoleLevelToRole(ctx.userId, roleId)) {
        text(ctx.res, 400, "Role level not enough or role not found");
        return;
      }
      const user = userById(userId);
      if (user === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (user.RoleLink.some((link) => link.roleId === roleId)) {
        text(ctx.res, 400, "Role already linked");
        return;
      }
      user.RoleLink.push({ roleId });
      ctx.hub.broadcast("role::Linked", { userId, roleId });
      json(ctx.res, "Role linked");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/role\/unlink$/,
    roleTerm: "manageRole",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const userId = String(b.userId ?? "");
      const roleId = String(b.roleId ?? "");
      if (roleId === "MEMBER" || roleId === "HOST") {
        text(ctx.res, 400, "You cannot unlink default role");
        return;
      }
      const user = userById(userId);
      if (user === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (!user.RoleLink.some((link) => link.roleId === roleId)) {
        text(ctx.res, 400, "Role not linked to user");
        return;
      }
      if (!compareRoleLevelToRole(ctx.userId, roleId)) {
        text(ctx.res, 400, "Role level not enough or role not found");
        return;
      }
      user.RoleLink = user.RoleLink.filter((link) => link.roleId !== roleId);
      ctx.hub.broadcast("role::Unlinked", { userId, roleId });
      json(ctx.res, "Role unlinked");
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/role\/delete$/,
    roleTerm: "manageRole",
    handler: (ctx) => {
      const roleId = String(obj(ctx.body).roleId ?? "");
      if (DEFAULT_ROLE_IDS.has(roleId)) {
        text(ctx.res, 400, "You cannot delete default role");
        return;
      }
      if (!compareRoleLevelToRole(ctx.userId, roleId)) {
        text(ctx.res, 400, "Role level not enough or role not found");
        return;
      }
      const index = ctx.store.roles.findIndex((r) => r.id === roleId);
      if (index === -1) {
        text(ctx.res, 404, "Role not found");
        return;
      }
      ctx.store.roles.splice(index, 1);
      for (const user of ctx.store.users) {
        user.RoleLink = user.RoleLink.filter((link) => link.roleId !== roleId);
      }
      for (const channel of ctx.store.channels) {
        channel.ChannelViewableRole = channel.ChannelViewableRole.filter(
          (v) => v.roleId !== roleId,
        );
      }
      // フロント RoleDeleted.ts が { roleId } を期待するためオブジェクト形式を維持
      ctx.hub.broadcast("role::Deleted", { roleId });
      json(ctx.res, "Role deleted", roleId);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/role\/([^/]+)$/,
    handler: (ctx) => {
      const role = roleById(ctx.params[0]);
      if (role === undefined) {
        text(ctx.res, 404, "Role not found");
        return;
      }
      json(ctx.res, "Role info", role);
    },
  },
];
