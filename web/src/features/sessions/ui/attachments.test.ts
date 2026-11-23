import { describe, expect, it } from "vitest";
import { ATTACH_BYTES, NO_ATTACHMENTS, attachmentsReducer, isStoring, pickFiles, readyIds, readyPaths, uploadRefusal, type AttachmentsState } from "./attachments.ts";

const file = (size = 100) => ({ size });
const stored = (id: string) => ({ id, name: `${id}.png`, isImage: true, path: `C:\\data\\attachments\\${id}\\${id}.png` });

describe("pickFiles (`session` BR-55)", () => {
  it("accepts files up to 10 MB and 5 per message", () => {
    // Act
    const picked = pickFiles(2, [file(), file(ATTACH_BYTES)]);
    // Assert
    expect(picked).toEqual({ accepted: [file(), file(ATTACH_BYTES)], refusal: null });
  });

  it("refuses a file over 10 MB, the others kept", () => {
    // Act
    const picked = pickFiles(0, [file(ATTACH_BYTES + 1), file()]);
    // Assert
    expect(picked).toEqual({ accepted: [file()], refusal: "Fichier trop lourd : 10 Mo au plus" });
  });

  it("refuses a sixth file", () => {
    // Act
    const picked = pickFiles(4, [file(), file()]);
    // Assert
    expect(picked).toEqual({ accepted: [file()], refusal: "5 fichiers au plus par message" });
  });

  it("words a sixth file of a ticket as its own refusal (`ticket` BR-14)", () => {
    // Act
    const picked = pickFiles(5, [file()], "5 fichiers au plus par ticket");
    // Assert
    expect(picked).toEqual({ accepted: [], refusal: "5 fichiers au plus par ticket" });
  });
});

describe("uploadRefusal (`session` BR-55)", () => {
  it("words the API's refusals in French", () => {
    // Act, Assert
    expect(uploadRefusal("attachment_type_refused")).toBe("Type non accepté : images PNG, JPG, WebP, GIF ou PDF");
    expect(uploadRefusal("payload_too_large")).toBe("Fichier trop lourd : 10 Mo au plus");
    expect(uploadRefusal(null)).toBe("Fichier non joint : réessaie");
  });
});

describe("attachmentsReducer (sessions-live FR-133)", () => {
  const added: AttachmentsState = attachmentsReducer(NO_ATTACHMENTS, { type: "add", files: [{ key: "1", name: "a.png" }, { key: "2", name: "b.pdf" }], refusal: null });

  it("holds an added file as stored only once its upload answers, « Envoyer » waiting meanwhile", () => {
    // Act
    const state = attachmentsReducer(added, { type: "stored", key: "1", attachment: stored("a") });
    // Assert
    expect(isStoring(state.files)).toBe(true);
    expect(readyIds(state.files)).toEqual(["a"]);
    expect(readyPaths(state.files)).toEqual(["C:\\data\\attachments\\a\\a.png"]);
  });

  it("drops a file refused by the API with its reason, the others kept", () => {
    // Act
    const state = attachmentsReducer(added, { type: "failed", key: "2", refusal: "Type non accepté : images PNG, JPG, WebP, GIF ou PDF" });
    // Assert
    expect(state.files.map((f) => f.key)).toEqual(["1"]);
    expect(state.refusal).toBe("Type non accepté : images PNG, JPG, WebP, GIF ou PDF");
  });

  it("removes a file on « Retirer », and ignores the late answer of its upload", () => {
    // Act
    const removed = attachmentsReducer(added, { type: "remove", key: "1" });
    const late = attachmentsReducer(removed, { type: "stored", key: "1", attachment: stored("a") });
    // Assert
    expect(late.files.map((f) => f.key)).toEqual(["2"]);
  });

  it("clears every file once the message is sent; a refused message keeps them", () => {
    // Arrange
    const ready = attachmentsReducer(added, { type: "stored", key: "1", attachment: stored("a") });
    // Act
    const sent = attachmentsReducer(ready, { type: "clear" });
    // Assert
    expect(sent).toEqual(NO_ATTACHMENTS);
    expect(ready.files).toHaveLength(2);
  });
});
