// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import {
  defineViewModel,
  type AR,
  type AttributeBlockDefinition,
  type IViewModel,
} from "@gi-tcg/core/gts/runtime";
import {
  AttachmentModel,
  AttachmentViewModel,
  CardModel,
  EventCardViewModel,
  EquipmentViewModel,
  SupportViewModel,
  type AttributeHelper,
  CharacterModel,
  CharacterSkillModel,
  CharacterSkillViewModel,
  CharacterViewModel,
  EntityModel,
  EntityViewModel,
  type CharacterSkillVMMeta,
  type CharacterVMMeta,
  type DefaultEntityVMMeta,
  type EntityVMMeta,
  type WithIdVMMeta,
} from "@gi-tcg/core/gts/vm";
import {
  registerAttachment,
  registerCharacter,
  registerEntity,
  registerInitiativeSkill,
  registerPassiveSkill,
  type AttachmentHandle,
  type CharacterHandle,
  type HandleT,
  type ExEntityType,
  type PassiveSkillHandle,
  type SkillHandle,
} from "@gi-tcg/core/data";
import type { VersionInfo } from "@gi-tcg/core";
import { CustomMetadata, getCustomDataRegistration } from "./context";

declare global {
  namespace GiTcg {
    interface VersionMetadata {
      customData: {};
    }
  }
}

const CUSTOM_DATA_VERSION_INFO: VersionInfo = {
  from: "customData",
  value: {},
};

function withCustomMetadata<
  Base extends new (...args: any[]) => {
    get id(): number;
    versionInfo: VersionInfo | null;
  },
>(Model: Base) {
  return class extends Model {
    readonly metadata = CustomMetadata.create();
    override versionInfo: VersionInfo | null = CUSTOM_DATA_VERSION_INFO;

    override set id(id: number) {
      throw new Error(
        "Cannot set id directly here, please use metadata's method",
      );
    }
    override get id() {
      return this.metadata.id;
    }
  };
}

export class CustomCharacterModel extends withCustomMetadata(CharacterModel) {}
export class CustomCardModel extends withCustomMetadata(CardModel) {}
export class CustomCharacterSkillModel extends withCustomMetadata(
  CharacterSkillModel,
) {}
export class CustomEntityModel extends withCustomMetadata(EntityModel) {
  constructor(type: ExEntityType) {
    super(type);
  }
}
export class CustomAttachmentModel extends withCustomMetadata(AttachmentModel) {
  constructor() {
    super("attachment");
  }
}

type CustomModel =
  | CustomCharacterModel
  | CustomCharacterSkillModel
  | CustomEntityModel
  | CustomAttachmentModel
  | CustomCardModel;

interface IdAttribute<Base extends { readonly id: number }> {
  <Meta extends Base, const Id extends number>(
    this: AR.This<Meta>,
    id: Id,
  ): AR.DoneRewriteMeta<WithIdVMMeta<Meta, Id>>;
  uniqueKey(): "id";
}

function specifyId<Handle extends number>(model: CustomModel, [id]: [number]) {
  model.metadata.specifyId(id);
  return id as Handle;
}

function customAttributes<T extends CustomModel>(h: AttributeHelper<T>) {
  return {
    description: h.simpleAttribute({ uniqueKey: "description" })(function (
      description: string,
    ) {
      this.metadata.customDescription = description;
    }),
    image: h.simpleAttribute({ uniqueKey: "image" })(function (image: string) {
      this.metadata.customImage = image;
    }),
  };
}

function internalAttribute<T extends CustomModel>(h: AttributeHelper<T>) {
  return h.simpleAttribute({ uniqueKey: "internal" })(function () {
    this.metadata.internal = true;
  });
}

function entityAttributes<
  T extends CustomEntityModel | CustomCardModel | CustomAttachmentModel,
>(h: AttributeHelper<T>) {
  return {
    ...customAttributes(h),
    playingDescription: h.simpleAttribute({ uniqueKey: "playingDescription" })(
      function (description: string) {
        this.metadata.customPlayingDescription = description;
      },
    ),
  };
}

function nameAttribute<Handle extends number>(h: AttributeHelper<CustomModel>) {
  return h.simpleAttribute({ uniqueKey: "name" })(
    function (name: string) {
      this.metadata.customName = name;
    },
    function () {
      return this.id as Handle;
    },
  );
}

const CustomCharacterViewModel = CharacterViewModel.extend(
  CustomCharacterModel,
  (h) => ({
    ...customAttributes(h),
    internal: internalAttribute(h),
    id: h.attribute<
      IdAttribute<CharacterVMMeta> & {
        as<Meta extends CharacterVMMeta>(
          this: AR.This<Meta>,
        ): CharacterHandle<Meta>;
      }
    >(() => {}, specifyId),
    name: nameAttribute<CharacterHandle>(h),
  }),
);

const CustomCharacterSkillViewModel = CharacterSkillViewModel.extend(
  CustomCharacterSkillModel,
  (h) => ({
    ...customAttributes(h),
    id: h.attribute<
      IdAttribute<CharacterSkillVMMeta> & {
        as<Meta extends CharacterSkillVMMeta>(
          this: AR.This<Meta>,
        ): Meta extends { initiativeSkillMode: "custom" }
          ? SkillHandle<Meta>
          : PassiveSkillHandle<Meta>;
      }
    >(() => {}, specifyId),
    name: nameAttribute<SkillHandle | PassiveSkillHandle>(h),
  }),
);

const CustomAttachmentViewModel = AttachmentViewModel.extend(
  CustomAttachmentModel,
  (h) => ({
    ...entityAttributes(h),
    id: h.attribute<
      IdAttribute<EntityVMMeta> & {
        as<Meta extends EntityVMMeta>(
          this: AR.This<Meta>,
        ): AttachmentHandle<Meta>;
      }
    >(() => {}, specifyId),
    name: nameAttribute<AttachmentHandle>(h),
  }),
);

function customEntityAttributes<T extends CustomEntityModel | CustomCardModel>(
  h: AttributeHelper<T>,
) {
  return {
    ...entityAttributes(h),
    id: h.attribute<
      IdAttribute<EntityVMMeta> & {
        as<Meta extends EntityVMMeta>(
          this: AR.This<Meta>,
        ): HandleT<Meta["type"], Meta>;
      }
    >(() => {}, specifyId),
    name: h.attribute<{
      (name: string): AR.Done;
      uniqueKey(): "name";
      as<Meta extends EntityVMMeta>(
        this: AR.This<Meta>,
      ): HandleT<Meta["type"], Meta>;
    }>(
      (model, [name]) => {
        model.metadata.customName = name;
      },
      (model) => model.id as HandleT<EntityVMMeta["type"], EntityVMMeta>,
    ),
  };
}

const CustomEntityViewModel = EntityViewModel.extend(
  CustomEntityModel,
  customEntityAttributes,
);

function customCardAttributes(h: AttributeHelper<CustomCardModel>) {
  return {
    ...customEntityAttributes(h),
    internal: internalAttribute(h),
    dynamicDescription: h.simpleAttribute({ uniqueKey: "dynamicDescription" })(
      function (description: string) {
        this.metadata.customDynamicDescription = description;
      },
    ),
  };
}

const CustomSupportViewModel = SupportViewModel.extend(
  CustomCardModel,
  customCardAttributes,
).bind("support");
const CustomEquipmentViewModel = EquipmentViewModel.extend(
  CustomCardModel,
  customCardAttributes,
).bind("equipment");
const CustomEventCardViewModel = EventCardViewModel.extend(
  CustomCardModel,
  customCardAttributes,
).bind("eventCard");

function registerModel(model: CustomModel) {
  const entry = model.getEntry();
  if (typeof entry === "symbol") {
    return;
  }
  getCustomDataRegistration().registerMetadata(model.metadata);
  switch (entry.__definition) {
    case "characters":
      return registerCharacter(entry);
    case "initiativeSkills":
      return registerInitiativeSkill(entry);
    case "passiveSkills":
      return registerPassiveSkill(entry);
    case "entities":
      return registerEntity(entry);
    case "attachments":
      return registerAttachment(entry);
  }
}

type CustomViewModel = IViewModel<CustomModel, AttributeBlockDefinition, []>;
type Definition<VM extends CustomViewModel> = () => AR.With<VM>;

export default defineViewModel(class CustomDataRootModel {}, (h) => {
  function definition<VM extends CustomViewModel>(vm: VM): Definition<VM> {
    return h.attribute<Definition<VM>>(
      (_, [], subView) => registerModel(vm.parse(subView)),
      (_, [], subView) => vm.parse(subView),
    );
  }

  function entity<T extends "status" | "combatStatus" | "summon">(type: T) {
    return definition(
      CustomEntityViewModel.bind(type).narrow(null! as DefaultEntityVMMeta<T>),
    );
  }

  return {
    character: definition(CustomCharacterViewModel),
    skill: definition(CustomCharacterSkillViewModel),
    status: entity("status"),
    combatStatus: entity("combatStatus"),
    summon: entity("summon"),
    support: definition(CustomSupportViewModel),
    equipment: definition(CustomEquipmentViewModel),
    eventCard: definition(CustomEventCardViewModel),
    attachment: definition(CustomAttachmentViewModel),
  };
});
